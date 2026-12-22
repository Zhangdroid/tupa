import { appManagement } from '../apps/management';
import { connectionApprovals } from '../apps/connections';
import { personGraphRoutes } from '../records/person-graph';
import { personalMemoryRoutes } from '../memory/personal';
import { loginSessionRoutes } from './sessions';
import { builtinAppManifests } from '@tupa/schemas/app-manifests';
import { authorizationRoutes } from './authorizations';
import { proposalManagement } from './proposals';
import { privateReferences } from './references';
import { ownerDirectory } from '../records/directory';
import { inventoryRoutes } from '../records/inventory';
import { projectionManagement } from '../projections/access';
import { accessAuditRoutes } from './access-audit';
import { appGrantRoutes } from './app-grants';
import { day, digest, id, random, requireThat } from '../core/platform';
import type { Platform, Principal } from '../core/platform';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import {
  audit,
  hashPassword,
  passkeyOnly,
  rateLimit,
  recentLogin,
  sessionPrincipal,
  verifyPassword,
} from './credentials';
import { photoBodyLimit, profileRoutes } from './profile';
import { displayName, input, newPassword, passwordInput } from './validation';
import type { CloudApp } from '../api/types';

async function profile(platform: Platform, principal: Principal) {
  const [user] = await platform.db.all<{
    id: string;
    email: string;
    name: string;
    verified: number;
    admin: number;
    quota: number;
    photo: string | null;
  }>(
    `SELECT id,email,name,verified,admin,quota,
     (SELECT id FROM user_photos WHERE user=users.id) AS photo
     FROM users WHERE id=? AND deleting=0`,
    principal.user,
  );
  requireThat(user, 401, 'invalid_token');
  return {
    ...user,
    verified: Boolean(user.verified),
    admin: Boolean(user.admin),
    zoneId: principal.zoneId,
  };
}

/**
 * Confirms that the owner is present before a change that locks others out or
 * deletes data. An account without a password needs a recent login instead.
 */
export async function confirmOwner(platform: Platform, principal: Principal, password?: string) {
  await rateLimit(platform, 'confirm-password', principal.user, 10);
  const [user] = await platform.db.all<{ pass: string; deleting: number; created: number }>(
    'SELECT u.pass,u.deleting,t.created FROM users u JOIN sessions t ON t.user=u.id WHERE u.id=? AND t.token=?',
    principal.user,
    principal.token,
  );
  requireThat(user, 401, 'invalid_token');
  if (user.pass === passkeyOnly)
    // An interrupted deletion was already confirmed, and a new login is no longer possible.
    requireThat(
      user.deleting || user.created > Date.now() - recentLogin,
      403,
      'recent_login_required',
    );
  else
    requireThat(
      await verifyPassword(platform, password ?? '', user.pass),
      401,
      'invalid_credentials',
    );
  return user.pass;
}

/** Removes every stored file of a space whose owner is already marked as deleting. */
export async function eraseFiles(platform: Platform, space: string) {
  try {
    await platform.db.run(
      'DELETE FROM asset_uploads WHERE zone IN (SELECT id FROM zones WHERE space=?)',
      space,
    );
    for (;;) {
      const objects = await platform.db.all<{ key: string }>(
        `SELECT key FROM asset_objects a JOIN zones z ON z.id=a.zone WHERE z.space=?
         UNION
         SELECT coalesce(b.storage_key,b.zone||'/'||b.hash) AS key
         FROM blobs b JOIN zones z ON z.id=b.zone WHERE z.space=? LIMIT 100`,
        space,
        space,
      );
      if (objects.length === 0) break;
      for (const { key } of objects) {
        await platform.storage.delete(key);
        await platform.db.batch([
          [
            'DELETE FROM asset_objects WHERE key=? AND zone IN (SELECT id FROM zones WHERE space=?)',
            key,
            space,
          ],
          [
            "DELETE FROM blobs WHERE coalesce(storage_key,zone||'/'||hash)=? AND zone IN (SELECT id FROM zones WHERE space=?)",
            key,
            space,
          ],
        ]);
      }
    }
  } catch {
    requireThat(false, 503, 'deletion_incomplete');
  }
}

export function accountRoutes(app: CloudApp, platform: Platform) {
  const me = app.basePath('/v1/me');
  me.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const deletionOnly = c.req.method === 'DELETE' && c.req.path === '/v1/me';
    c.set(
      'principal',
      await sessionPrincipal(platform, c.req.header('Authorization'), deletionOnly),
    );
    await next();
  });
  const smallBody = bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => c.json({ error: 'invalid_request' }, 413),
  });
  me.use('*', (c, next) => (c.req.path === '/v1/me/photo' ? photoBodyLimit : smallBody)(c, next));

  ownerDirectory(me, platform.db);
  inventoryRoutes(me, platform);
  me.get('/app-manifests', (c) => c.json(builtinAppManifests()));
  appManagement(me, platform);
  connectionApprovals(me, platform);
  appGrantRoutes(me, platform);
  authorizationRoutes(me, platform);
  loginSessionRoutes(me, platform);
  proposalManagement(me, platform);
  accessAuditRoutes(me, platform);
  privateReferences(me, platform);
  personalMemoryRoutes(me, platform);
  personGraphRoutes(me, platform);
  projectionManagement(me, platform);
  profileRoutes(me, platform);

  me.get('/', async (c) => c.json(await profile(platform, c.get('principal'))));

  me.patch('/', async (c) => {
    const principal = c.get('principal');
    const { name } = input(z.object({ name: displayName }), await c.req.json().catch(() => null));
    const changed = await platform.db.run(
      `UPDATE users SET name=? WHERE id=? AND deleting=0
       AND EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>?)`,
      name,
      principal.user,
      principal.token,
      Date.now(),
    );
    requireThat(changed, 401, 'invalid_token');
    await audit(platform, principal.user, 'profile_updated', principal.device);
    return c.json(await profile(platform, principal));
  });

  me.post('/password', async (c) => {
    const principal = c.get('principal');
    const { currentPassword, password } = input(
      z.object({ currentPassword: passwordInput.optional(), password: newPassword }),
      await c.req.json().catch(() => null),
    );
    const oldPass = await confirmOwner(platform, principal, currentPassword);
    const pass = await hashPassword(platform, password);
    const changed = await platform.db.run(
      `UPDATE users SET pass=? WHERE id=? AND pass=? AND deleting=0
       AND EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>?)`,
      pass,
      principal.user,
      oldPass,
      principal.token,
      Date.now(),
    );
    requireThat(changed, 401, 'invalid_token');
    return c.body(null, 204);
  });

  me.get('/devices', async (c) => {
    const principal = c.get('principal');
    const devices = await platform.db.all<{ id: string; createdAt: number; expiresAt: number }>(
      `SELECT device AS id,min(created) AS createdAt,max(until_ms) AS expiresAt FROM sessions
       WHERE user=? AND scope='session' AND until_ms>? GROUP BY device ORDER BY createdAt DESC,id`,
      principal.user,
      Date.now(),
    );
    return c.json({
      devices: devices.map((entry) => ({ ...entry, current: entry.id === principal.device })),
    });
  });

  me.delete('/devices/:id', async (c) => {
    const principal = c.get('principal');
    const revoked = await platform.db.run(
      "DELETE FROM sessions WHERE user=? AND device=? AND scope='session'",
      principal.user,
      c.req.param('id'),
    );
    if (revoked) await audit(platform, principal.user, 'device_revoked', principal.device);
    return c.body(null, 204);
  });

  me.get('/tokens', async (c) => {
    const principal = c.get('principal');
    const tokens = await platform.db.all(
      `SELECT device AS id,label,scope,zone AS zoneId,created AS createdAt,expires AS expiresAt
       FROM sessions WHERE user=? AND scope IN ('read','write') AND expires>? ORDER BY created DESC,device`,
      principal.user,
      Date.now(),
    );
    return c.json({ tokens });
  });

  me.post('/tokens', async (c) => {
    const principal = c.get('principal');
    const { label, scope, zoneId, expiresInDays } = input(
      // Reject misplaced app-grant restrictions instead of silently issuing broader access.
      z.strictObject({
        label: displayName.optional(),
        scope: z.enum(['read', 'write']).default('read'),
        zoneId: z.string().min(1).max(128).optional(),
        expiresInDays: z.number().int().min(1).max(90).default(30),
      }),
      await c.req.json().catch(() => null),
    );
    await rateLimit(platform, 'pat-user', principal.user, 20);
    if (zoneId !== undefined) {
      const [zone] = await platform.db.all(
        'SELECT id FROM zones WHERE space=? AND id=?',
        principal.space,
        zoneId,
      );
      requireThat(zone, 404, 'zone_not_found');
    }
    const token = random();
    const tokenId = id();
    const now = Date.now();
    const expiresAt = now + expiresInDays * day;
    const changed = await platform.db.run(
      `INSERT INTO sessions(token,user,device,expires,until_ms,scope,zone,created,label)
       SELECT ?,t.user,?,?,?,?,?,?,? FROM sessions t JOIN users u ON u.id=t.user WHERE t.token=?
       AND t.expires>? AND u.deleting=0`,
      await digest(token),
      tokenId,
      expiresAt,
      expiresAt,
      scope,
      zoneId ?? null,
      now,
      label ?? null,
      principal.token,
      now,
    );
    requireThat(changed, 401, 'invalid_token');
    await audit(platform, principal.user, 'token_created', principal.device);
    return c.json(
      { id: tokenId, token, label: label ?? null, scope, zoneId: zoneId ?? null, expiresAt },
      201,
    );
  });

  me.delete('/tokens/:id', async (c) => {
    const principal = c.get('principal');
    const revoked = await platform.db.run(
      "DELETE FROM sessions WHERE user=? AND device=? AND scope IN ('read','write')",
      principal.user,
      c.req.param('id'),
    );
    if (revoked) await audit(platform, principal.user, 'token_revoked', principal.device);
    return c.body(null, 204);
  });

  me.get('/audit', async (c) => {
    const principal = c.get('principal');
    const before = input(
      z.coerce.number().int().positive(),
      c.req.query('before') ?? Number.MAX_SAFE_INTEGER,
    );
    const events = await platform.db.all(
      'SELECT seq,action,at,device FROM audit WHERE user=? AND seq<? ORDER BY seq DESC LIMIT 100',
      principal.user,
      before,
    );
    return c.json({ events });
  });

  me.delete('/', async (c) => {
    const principal = c.get('principal');
    const { password } = input(
      z.object({ password: passwordInput.optional() }),
      await c.req.json().catch(() => null),
    );
    const pass = await confirmOwner(platform, principal, password);
    const now = Date.now();
    const marked = await platform.db.run(
      `UPDATE users SET deleting=1 WHERE id=? AND pass=?
       AND EXISTS(SELECT 1 FROM sessions WHERE token=? AND until_ms>?)
       AND (deleting=1 OR NOT EXISTS (
         SELECT 1 FROM asset_objects a JOIN zones z ON z.id=a.zone JOIN spaces s ON s.id=z.space
         WHERE s.owner=users.id AND a.pending=1 AND a.expires>?
       ))`,
      principal.user,
      pass,
      principal.token,
      now,
      now,
    );
    requireThat(marked, 409, 'deletion_blocked');
    await eraseFiles(platform, principal.space);
    await platform.db.run('DELETE FROM users WHERE id=? AND deleting=1', principal.user);
    return c.body(null, 204);
  });
}
