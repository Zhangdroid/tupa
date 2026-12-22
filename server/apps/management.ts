import { appProjectionPurpose } from '@tupa/schemas/app-projections';
import type { Statement } from '../core/platform';
import {
  appCredential,
  appCredentialInput,
  appMigrationInput,
  appDeclaration,
  appId as appIdSchema,
  includesAccess,
  type AppDeclaration,
} from '@tupa/schemas/apps';
import { uuid } from '@tupa/schemas';
import { json } from '../api/request';
import type { CloudApp } from '../api/types';
import { audit, rateLimit, recheckPrincipal } from '../auth/credentials';
import { day, digest, id, random, requireThat, type Platform } from '../core/platform';
import { migrate, validateUpgrade } from './migration';
import { installedManifest, reindexTypes } from './declarations';

const liveSession = `EXISTS(SELECT 1 FROM sessions a JOIN users u ON u.id=a.user
  WHERE a.token=? AND a.user=? AND a.scope='session' AND min(a.expires,a.until_ms)>? AND u.deleting=0)`;

function changedRoles(before?: AppDeclaration, after?: AppDeclaration) {
  const roles = (app: AppDeclaration | undefined, type: string) => {
    const { title, start, timeZone } = app?.types[type] ?? {};
    return JSON.stringify([title, start, timeZone]);
  };
  return [
    ...new Set([...Object.keys(before?.types ?? {}), ...Object.keys(after?.types ?? {})]),
  ].filter((type) => roles(before, type) !== roles(after, type));
}

// Invalidate policies and their grants in the same transaction as a
// declaration change. Reinstalling a publisher cannot revive old access.
function withdrawProjections(
  owner: string,
  expected: string | null,
  before?: AppDeclaration,
  after?: AppDeclaration,
): Statement[] {
  if (!before) return [];
  const removed = Object.entries(before.types).flatMap(([type, spec]) => {
    if (!spec.projects) return [];
    const name = appProjectionPurpose(type, spec);
    const next = after?.types[type];
    return next?.projects && appProjectionPurpose(type, next) === name ? [] : [name];
  });
  if (!removed.length) return [];
  return [
    [
      `DELETE FROM projection_policies WHERE purpose IN (SELECT value FROM json_each(?))
    AND zone IN (SELECT z.id FROM zones z JOIN spaces s ON z.space=s.id WHERE s.owner=?)
    AND (SELECT manifest FROM apps WHERE owner=? AND app=?) IS ?`,
      JSON.stringify(removed),
      owner,
      owner,
      before.appId,
      expected,
    ],
  ];
}

// Mounted under the login-session-only account router. A declaration is data:
// installing one runs nothing and authorizes nobody.
export function appManagement(me: CloudApp, platform: Platform) {
  const { db } = platform;
  const view = (row: { manifest: string; installedAt: number; updatedAt: number }) => ({
    ...row,
    manifest: appDeclaration.parse(JSON.parse(row.manifest)),
  });
  const columns = 'SELECT manifest,installed AS installedAt,updated AS updatedAt FROM apps ';

  me.get('/apps', async (c) => {
    const p = c.get('principal');
    requireThat(!Object.keys(c.req.query()).length);
    const rows = await db.all<Parameters<typeof view>[0]>(
      columns + 'WHERE owner=? ORDER BY app',
      p.user,
    );
    await recheckPrincipal(platform, p);
    return c.json({ version: 1, items: rows.map(view) });
  });

  me.put('/apps/:appId', async (c) => {
    const p = c.get('principal');
    const manifest = appDeclaration.parse(await json(c));
    const { appId } = manifest;
    requireThat(appId === c.req.param('appId'), 400, 'app_id_mismatch');
    const previous = await installedManifest(db, p.user, appId);
    const raw = validateUpgrade(previous, manifest);
    if (previous?.raw !== raw) {
      const now = Date.now();
      // An ID inside another app's namespace would let two publishers claim one type.
      const available =
        liveSession +
        ` AND NOT EXISTS(SELECT 1 FROM apps o WHERE o.owner=? AND o.app<>? AND (
          substr(o.app,1,length(?)+1)=?||'.' OR substr(?,1,length(o.app)+1)=o.app||'.'))`;
      await db.batch([
        [
          `INSERT INTO apps(owner,app,manifest,installed,updated) SELECT ?,?,?,?,? WHERE ` +
            available +
            ' AND (SELECT manifest FROM apps WHERE owner=? AND app=?) IS ?' +
            ' ON CONFLICT(owner,app) DO UPDATE SET manifest=excluded.manifest,updated=excluded.updated',
          p.user,
          appId,
          raw,
          now,
          now,
          p.token,
          p.user,
          now,
          p.user,
          appId,
          appId,
          appId,
          appId,
          p.user,
          appId,
          previous?.raw ?? null,
        ],
        ...withdrawProjections(p.user, raw, previous?.manifest, manifest),
        ...reindexTypes(p.user, appId, raw, changedRoles(previous?.manifest, manifest)),
      ]);
      requireThat(
        (await installedManifest(db, p.user, appId))?.raw === raw,
        409,
        'app_namespace_conflict',
      );
      await audit(platform, p.user, previous ? 'app_updated' : 'app_installed', p.device);
    }
    const [row] = await db.all<Parameters<typeof view>[0]>(
      columns + 'WHERE owner=? AND app=?',
      p.user,
      appId,
    );
    await recheckPrincipal(platform, p);
    requireThat(row, 404, 'app_not_installed');
    requireThat(row.manifest === raw, 409, 'app_changed');
    return c.json(view(row));
  });

  me.post('/apps/:appId/migrate', async (c) => {
    const p = c.get('principal');
    const app = appIdSchema.parse(c.req.param('appId'));
    return c.json(await migrate(platform, p, app, appMigrationInput.parse(await json(c))));
  });

  // Records stay with the owner. Only the declaration and its credentials go.
  me.delete('/apps/:appId', async (c) => {
    const p = c.get('principal');
    const appId = appIdSchema.parse(c.req.param('appId'));
    const previous = await installedManifest(db, p.user, appId);
    if (previous) {
      const now = Date.now();
      const actor = [p.user, appId, previous.raw, p.token, p.user, now] as const;
      const credentials =
        " FROM sessions WHERE user=? AND scope='app' AND json_extract(app_access,'$.appId')=? AND " +
        'EXISTS(SELECT 1 FROM apps WHERE owner=? AND app=? AND manifest=?) AND ' +
        liveSession;
      await db.batch([
        [
          `INSERT INTO audit(user,action,at,device) SELECT user,'app_access_revoked',?,device` +
            credentials,
          now,
          p.user,
          appId,
          ...actor,
        ],
        ['DELETE' + credentials, p.user, appId, ...actor],
        ['DELETE FROM apps WHERE owner=? AND app=? AND manifest=? AND ' + liveSession, ...actor],
        ...withdrawProjections(p.user, null, previous.manifest),
        ...reindexTypes(p.user, appId, null, changedRoles(previous.manifest)),
      ]);
      await recheckPrincipal(platform, p);
      requireThat(!(await installedManifest(db, p.user, appId)), 409, 'app_changed');
      await audit(platform, p.user, 'app_uninstalled', p.device);
    }
    return c.body(null, 204);
  });

  me.post('/apps/:appId/credentials', async (c) => {
    const p = c.get('principal');
    const appId = appIdSchema.parse(c.req.param('appId'));
    const { zoneId, access, assetTypes, allowMemory, allowMcp, expiresInDays } =
      appCredentialInput.parse(await json(c));
    await rateLimit(platform, 'app-credential', p.user, 60);
    const installed = await installedManifest(db, p.user, appId);
    requireThat(installed, 404, 'app_not_installed');
    const { manifest, raw } = installed;
    requireThat(
      access.every((entry) => includesAccess(manifest.access, entry)) &&
        (!assetTypes || assetTypes.every((type) => manifest.types[type]?.attachments)),
      422,
      'access_not_declared',
    );
    const [zone] = await db.all('SELECT 1 FROM zones WHERE id=? AND space=?', zoneId, p.space);
    requireThat(zone, 404, 'zone_not_found');
    const now = Date.now();
    const credential = appCredential.parse({
      id: id(),
      appId,
      zoneId,
      types: Object.keys(manifest.types),
      assetTypes,
      access,
      allowMemory,
      allowMcp,
      createdAt: now,
      expiresAt: now + expiresInDays * day,
    });
    const token = 'app_' + random();
    const inserted = await db.run(
      `INSERT INTO sessions(token,user,device,expires,until_ms,scope,zone,created,app_access)
       SELECT ?,?,?,?,?,'app',z.id,?,? FROM zones z JOIN apps a ON a.owner=? AND a.app=? AND a.manifest=?
       WHERE z.id=? AND z.space=? AND ` + liveSession,
      await digest(token),
      p.user,
      credential.id,
      credential.expiresAt,
      credential.expiresAt,
      now,
      JSON.stringify(credential),
      p.user,
      appId,
      raw,
      zoneId,
      p.space,
      p.token,
      p.user,
      now,
    );
    requireThat(inserted, 409, 'app_changed');
    await audit(platform, p.user, 'app_access_created', credential.id);
    return c.json({ ...credential, token }, 201);
  });

  me.delete('/apps/:appId/credentials/:id', async (c) => {
    const p = c.get('principal');
    const key = uuid.parse(c.req.param('id'));
    const removed = await db.run(
      `DELETE FROM sessions WHERE scope='app' AND user=? AND device=?
       AND json_extract(app_access,'$.appId')=?`,
      p.user,
      key,
      appIdSchema.parse(c.req.param('appId')),
    );
    if (removed) await audit(platform, p.user, 'app_access_revoked', key);
    return c.body(null, 204);
  });
}
