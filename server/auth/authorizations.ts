import {
  authorizations,
  revokeApplicationInput,
  type NamedGrant,
  type Authorizations,
} from '@tupa/schemas/authorizations';
import { proposalGrant } from '@tupa/schemas/proposals';
import { appCredential } from '@tupa/schemas/apps';
import { storedGrant } from '@tupa/schemas/evidence';
import type { CloudApp } from '../api/types';
import { json } from '../api/request';
import { requireThat, type Platform } from '../core/platform';
import { activeProjectionGrants } from '../projections/access';
import { recheckPrincipal } from './credentials';

type Row = {
  kind: 'read' | 'write' | 'proposal' | 'evidence' | 'projection' | 'app';
  id: string;
  expiresAt: number;
  zoneId: string | null;
  config: string | null;
};

// A connected AI client renews its short access token until until_ms.
const lasts = `CASE scope WHEN 'app' THEN until_ms ELSE min(expires,until_ms) END`;
// One SQLite snapshot across all credential families. Never group a token by
// label: labels and login device names are arbitrary user-provided text.
const inventory =
  `SELECT scope AS kind,device AS id,${lasts} AS expiresAt,zone AS zoneId,
  coalesce(app_grant,proposal,app_access) AS config FROM sessions
  WHERE user=? AND scope IN ('read','write','proposal','evidence','app')
    AND ${lasts}>unixepoch('subsec')*1000
  UNION ALL
  SELECT 'projection',id,expiresAt,NULL,json_object('appId',appId,'bindingId',bindingId,'purpose',purpose)
  FROM (` +
  activeProjectionGrants +
  ' AND b.subject=?) ORDER BY id';

function summarize(rows: Row[]) {
  const apps = new Map<string, NamedGrant[]>();
  const personalTokens: Authorizations['personalTokens'] = [];
  function add(appId: string, grant: NamedGrant) {
    const group = apps.get(appId) ?? [];
    group.push(grant);
    apps.set(appId, group);
  }
  for (const { kind, id, expiresAt, zoneId, config } of rows) {
    if (kind === 'read' || kind === 'write') {
      personalTokens.push({ id, expiresAt, scope: kind, zoneId });
      continue;
    }
    requireThat(config, 500, 'invalid_grant');
    if (kind === 'evidence') {
      const grant = storedGrant.parse(JSON.parse(config));
      add(grant.appId, {
        kind,
        id,
        expiresAt,
        zoneId: grant.zoneId,
        allowMcp: grant.allowMcp,
        access:
          'policy' in grant ? { policy: grant.policy } : { selectionCount: grant.sources.length },
      });
    } else if (kind === 'proposal') {
      const grant = proposalGrant.parse(JSON.parse(config));
      add(grant.appId, {
        kind,
        id,
        expiresAt,
        zoneId: grant.zoneId,
        recordId: grant.recordId,
        type: grant.type,
        fields: grant.fields,
      });
    } else if (kind === 'app') {
      const { appId, types, assetTypes, access, allowMemory, allowMcp, apps, connection } =
        appCredential.parse(JSON.parse(config));
      requireThat(zoneId, 500, 'invalid_grant');
      add(appId, {
        kind,
        id,
        expiresAt,
        zoneId,
        types,
        access,
        allowMemory,
        assetTypes,
        allowMcp,
        ...(apps ? { apps } : {}),
        ...(connection
          ? {
              connection: {
                clientName: connection.clientName,
                redirectHost: connection.redirectHost,
              },
            }
          : {}),
      });
    } else {
      const { appId, bindingId, purpose } = JSON.parse(config) as { appId: string } & Extract<
        NamedGrant,
        { kind: 'projection' }
      >;
      add(appId, { kind, id, expiresAt, bindingId, purpose });
    }
  }
  return authorizations.parse({
    version: 1,
    personalTokens,
    apps: [...apps.keys()].sort().map((appId) => ({ appId, grants: apps.get(appId) })),
  });
}

export function authorizationRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.get('/authorizations', async (c) => {
    const p = c.get('principal');
    requireThat(Object.keys(c.req.query()).length === 0);
    const page = summarize(await db.all<Row>(inventory, p.user, p.user));
    await recheckPrincipal(platform, p);
    return c.json(page);
  });
  me.post('/authorizations/revoke', async (c) => {
    const p = c.get('principal');
    requireThat(Object.keys(c.req.query()).length === 0);
    const { appId } = revokeApplicationInput.parse(await json(c));
    const now = Date.now();
    // The same session predicate and cutoff apply to every statement in this
    // atomic batch. A lost session cannot cause a partial group revocation.
    const actor = ` AND EXISTS(SELECT 1 FROM sessions a JOIN users u ON u.id=a.user
      WHERE a.token=? AND a.user=? AND a.scope='session' AND min(a.expires,a.until_ms)>? AND u.deleting=0)`;
    const sessions =
      ` FROM sessions WHERE user=? AND scope IN ('evidence','proposal','app')
      AND json_extract(coalesce(app_grant,proposal,app_access),'$.appId')=?` + actor;
    // Match the issuer, even when the binding grants access to another owner's zone.
    const views =
      ` FROM projection_grants WHERE namespace IN (
      SELECT seed FROM projection_namespaces WHERE subject=? AND app=?)` + actor;
    const args = [p.user, appId, p.token, p.user, now];
    await db.batch([
      [
        `INSERT INTO audit(user,action,at,device)
        SELECT user,CASE scope WHEN 'evidence' THEN 'app_grant_revoked' WHEN 'app' THEN 'app_access_revoked' ELSE 'proposal_grant_revoked' END,?,device` +
          sessions,
        now,
        ...args,
      ],
      [
        `INSERT INTO audit(user,action,at,device) SELECT ?,'projection_revoked',?,id` + views,
        p.user,
        now,
        ...args,
      ],
      ['DELETE' + sessions, ...args],
      ['DELETE' + views, ...args],
      // Also end an approval that its AI client has not collected yet.
      [
        `DELETE FROM connection_tokens WHERE user=? AND kind='code'
         AND json_extract(grant_json,'$.credential.appId')=?` + actor,
        ...args,
      ],
    ]);
    await recheckPrincipal(platform, p);
    return c.body(null, 204);
  });
}
