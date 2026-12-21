import { sessionId, loginSessions, authorizationImpact } from '@tupa/schemas/sessions';
import { revokeApplicationInput } from '@tupa/schemas/authorizations';
import { json } from '../api/request';
import type { CloudApp } from '../api/types';
import { requireThat, type Platform } from '../core/platform';
import { recheckPrincipal } from './credentials';

export function loginSessionRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.get('/sessions', async (c) => {
    const p = c.get('principal');
    requireThat(!Object.keys(c.req.query()).length);
    // Include logins with expired access but a usable refresh credential.
    const rows = await db.all<{ current: number; label: string | null }>(
      `SELECT session_id AS id,device,label,created AS createdAt,
       token=coalesce((SELECT parent FROM sessions WHERE token=?),?) AS current,
       max(expires,coalesce((SELECT max(expires) FROM sessions c WHERE c.parent=s.token),0))
         AS accessExpiresAt,until_ms AS expiresAt,
       count(*) OVER (PARTITION BY device) AS deviceSessions FROM sessions s
       WHERE user=? AND scope='session' AND parent IS NULL AND until_ms>unixepoch('subsec')*1000
       ORDER BY created DESC,session_id`,
      p.token,
      p.token,
      p.user,
    );
    await recheckPrincipal(platform, p);
    return c.json(
      loginSessions.parse({
        version: 1,
        items: rows.map(({ label, ...r }) => ({
          ...r,
          ...(label === null ? {} : { label }),
          current: !!r.current,
        })),
      }),
    );
  });

  me.delete('/sessions/:id', async (c) => {
    const p = c.get('principal');
    requireThat(!Object.keys(c.req.query()).length);
    const target = sessionId.parse(c.req.param('id'));
    const now = Date.now();
    const filter = ` FROM sessions WHERE scope='session' AND user=? AND session_id=?
      AND EXISTS(SELECT 1 FROM sessions a JOIN users u ON a.user=u.id
        WHERE a.scope='session' AND a.token=? AND a.user=? AND min(a.expires,a.until_ms)>? AND u.deleting=0)`;
    const args = [p.user, target, p.token, p.user, now];
    await db.batch([
      [
        `INSERT INTO audit(user,action,at,device) SELECT user,'session_revoked',?,session_id` +
          filter,
        now,
        ...args,
      ],
      ['DELETE' + filter, ...args],
    ]);
    // Self-revocation is valid. Do not require that the caller still exists.
    return c.body(null, 204);
  });

  me.post('/authorizations/impact', async (c) => {
    const p = c.get('principal');
    requireThat(!Object.keys(c.req.query()).length);
    const { appId } = revokeApplicationInput.parse(await json(c));
    // Include expired rows exactly as group revocation does. A private pointer
    // can still exist after the credential became unusable.
    const [row] = await db.all<{
      evidence: number;
      proposal: number;
      projection: number;
      app: number;
      privateReferences: number;
      pendingProposals: number;
    }>(
      `WITH named AS (
         SELECT token,scope,device FROM sessions WHERE user=? AND scope IN ('evidence','proposal','app')
         AND json_extract(coalesce(app_grant,proposal,app_access),'$.appId')=?
       )
       SELECT (SELECT count(*) FROM named WHERE scope='evidence') AS evidence,
       (SELECT count(*) FROM named WHERE scope='proposal') AS proposal,
       (SELECT count(*) FROM named WHERE scope='app') AS app,
       (SELECT count(*) FROM projection_grants WHERE namespace IN (
         SELECT seed FROM projection_namespaces WHERE subject=? AND app=?)) AS projection,
       (SELECT count(*) FROM private_references WHERE owner=? AND grant_token IN (
         SELECT token FROM named WHERE scope='evidence')) AS privateReferences,
       (SELECT count(*) FROM proposals WHERE owner=? AND state='pending' AND grant_id IN (
         SELECT device FROM named WHERE scope='proposal')) AS pendingProposals`,
      p.user,
      appId,
      p.user,
      appId,
      p.user,
      p.user,
    );
    requireThat(row, 500, 'impact_unavailable');
    const { privateReferences, pendingProposals, app, ...credentials } = row;
    await recheckPrincipal(platform, p);
    return c.json(
      authorizationImpact.parse({
        version: 1,
        appId,
        credentials: { ...credentials, ...(app ? { app } : {}) },
        privateReferences,
        pendingProposals,
      }),
    );
  });
}
