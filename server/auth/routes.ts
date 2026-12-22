import { digest, id, random, requireThat } from '../core/platform';
import type { Platform } from '../core/platform';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import {
  accessLifetime,
  audit,
  findPrincipal,
  hashPassword,
  rateLimit,
  sessionInsert,
  sessionPrincipal,
  tokenPair,
  verifyPassword,
} from './credentials';
import {
  deviceName,
  emailAddress,
  input,
  newPassword,
  passwordInput,
  tokenInput,
} from './validation';
import { passkeyRoutes, beginLogin } from './passkeys';
import { accountRoutes } from './account';
import { cleanupCodes, setupRoutes } from './setup';
import { admit, applicant, createAccount } from './registration';
import { recoveryRoutes } from './recovery';
import { deviceSignIn, forgetDeviceCookie } from './device';
import type { CloudApp } from '../api/types';

const loginInput = z.object({
  email: emailAddress,
  password: passwordInput,
  device: deviceName.optional(),
});
const registerInput = applicant.extend({ password: newPassword });

export function authenticate(platform: Platform, rawToken: string, requestedZone?: string) {
  return findPrincipal(platform, rawToken, requestedZone);
}

async function issueCode(
  platform: Platform,
  kind: 'verify' | 'reset' | 'invite',
  email: string,
  lifetime: number,
  user: string | null,
) {
  const token = random();
  const now = Date.now();
  requireThat(
    await platform.db.run(
      `INSERT INTO codes(hash,kind,email,expires,user)
       SELECT ?,?,?,?,? WHERE ? IS NULL OR EXISTS (
         SELECT 1 FROM users WHERE id=? AND deleting=0 AND email=?
       )`,
      await digest(token),
      kind,
      email,
      now + lifetime,
      user,
      user,
      user,
      email,
    ),
    400,
    'invalid_code',
  );
  return token;
}

export function authRoutes(app: CloudApp, platform: Platform) {
  app.use('/v1/auth/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.use(
    '/v1/auth/*',
    bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'invalid_request' }, 413) }),
  );

  app.post('/v1/auth/register', async (c) => {
    const data = input(registerInput, await c.req.json().catch(() => null));
    await rateLimit(platform, 'register-ip', c.req.header('CF-Connecting-IP') ?? 'local', 40);
    const admission = await admit(platform, data);
    const pass = await hashPassword(platform, data.password);
    return c.json(await createAccount(platform, data, admission, pass), 201);
  });

  app.post('/v1/auth/login', async (c) => {
    const {
      email,
      password,
      device: requestedDevice,
    } = input(loginInput, await c.req.json().catch(() => null));
    await rateLimit(platform, 'login-ip', c.req.header('CF-Connecting-IP') ?? 'local', 120);
    await rateLimit(platform, 'login-email', email, 10);
    const [user] = await platform.db.all<{
      id: string;
      pass: string;
      zoneId: string;
      require_key: number;
      auth_epoch: number;
    }>(
      `SELECT u.id,u.pass,u.require_key,u.auth_epoch,z.id AS zoneId FROM users u
       JOIN spaces s ON s.owner=u.id JOIN zones z ON z.space=s.id AND z.name='Personal'
       WHERE u.email=? AND u.deleting=0`,
      email,
    );
    requireThat(
      (await verifyPassword(platform, password, user?.pass)) && user,
      401,
      'invalid_credentials',
    );
    const deviceId = requestedDevice ?? id();
    if (user.require_key) return c.json(await beginLogin(platform, deviceId, user), 202);
    const pair = await tokenPair();
    const now = Date.now();
    await platform.db.batch([
      sessionInsert(user.id, deviceId, pair, now, user.pass, user.auth_epoch),
      [
        "INSERT INTO audit(user,action,at,device) SELECT user,'login',?,device FROM sessions WHERE token=?",
        now,
        pair.accessHash,
      ],
    ]);
    const [created] = await platform.db.all(
      'SELECT token FROM sessions WHERE token=?',
      pair.accessHash,
    );
    requireThat(created, 401, 'invalid_credentials');
    return c.json({
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      zoneId: user.zoneId,
    });
  });

  app.post('/v1/auth/refresh', async (c) => {
    const { refreshToken } = input(
      z.object({ refreshToken: tokenInput }),
      await c.req.json().catch(() => null),
    );
    const [pair, refreshHash] = await Promise.all([tokenPair(), digest(refreshToken)]);
    const now = Date.now();
    const rotated = await platform.db.run(
      `UPDATE sessions SET token=?,refresh=?,expires=min(until_ms,?)
       WHERE scope='session' AND refresh=? AND until_ms>?
       AND EXISTS (SELECT 1 FROM users WHERE id=sessions.user AND deleting=0)`,
      pair.accessHash,
      pair.refreshHash,
      now + accessLifetime,
      refreshHash,
      now,
    );
    requireThat(rotated, 401, 'invalid_token');
    const principal = await authenticate(platform, pair.accessToken);
    return c.json({
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      zoneId: principal.zoneId,
    });
  });

  app.post('/v1/auth/logout', async (c) => {
    const principal = await sessionPrincipal(platform, c.req.header('Authorization'));
    await platform.db.batch([
      [
        "INSERT INTO audit(user,action,at,device) SELECT user,'logout',?,device FROM sessions WHERE user=? AND device=? AND scope='session' LIMIT 1",
        Date.now(),
        principal.user,
        principal.device,
      ],
      [
        "DELETE FROM sessions WHERE user=? AND device=? AND scope='session'",
        principal.user,
        principal.device,
      ],
    ]);
    forgetDeviceCookie(c, platform);
    return c.body(null, 204);
  });

  app.post('/v1/auth/verify/request', async (c) => {
    const principal = await sessionPrincipal(platform, c.req.header('Authorization'));
    if (principal.verified) return c.body(null, 202);
    const deliver = platform.deliver;
    requireThat(deliver, 503, 'delivery_unavailable');
    await rateLimit(platform, 'verify-user', principal.user, 3);
    await cleanupCodes(platform);
    const [user] = await platform.db.all<{ email: string }>(
      'SELECT email FROM users WHERE id=?',
      principal.user,
    );
    requireThat(user, 401, 'invalid_token');
    const token = await issueCode(
      platform,
      'verify',
      user.email,
      24 * 60 * 60 * 1000,
      principal.user,
    );
    await deliver(user.email, 'verify', token);
    return c.body(null, 202);
  });

  app.post('/v1/auth/verify', async (c) => {
    const { token } = input(z.object({ token: tokenInput }), await c.req.json().catch(() => null));
    const changed = await platform.db.run(
      `UPDATE users SET verified=1 WHERE deleting=0 AND verified=0 AND id=(
        SELECT user FROM codes WHERE hash=? AND kind='verify' AND expires>?
      )`,
      await digest(token),
      Date.now(),
    );
    requireThat(changed, 400, 'invalid_code');
    return c.body(null, 204);
  });

  app.post('/v1/auth/reset/request', async (c) => {
    const { email } = input(
      z.object({ email: emailAddress }),
      await c.req.json().catch(() => null),
    );
    const deliver = platform.deliver;
    requireThat(deliver, 503, 'delivery_unavailable');
    await rateLimit(platform, 'reset-ip', c.req.header('CF-Connecting-IP') ?? 'local', 40);
    await rateLimit(platform, 'reset-email', email, 3);
    await cleanupCodes(platform);
    const [user] = await platform.db.all<{ id: string }>(
      'SELECT id FROM users WHERE email=? AND deleting=0',
      email,
    );
    if (user) {
      try {
        const token = await issueCode(platform, 'reset', email, 30 * 60 * 1000, user.id);
        await deliver(email, 'reset', token);
      } catch {
        // Return the same response for missing accounts and delivery failures.
      }
    }
    return c.body(null, 202);
  });

  app.post('/v1/auth/reset', async (c) => {
    const { token, password } = input(
      z.object({ token: tokenInput, password: newPassword }),
      await c.req.json().catch(() => null),
    );
    const hash = await digest(token);
    const [code] = await platform.db.all(
      "SELECT hash FROM codes WHERE hash=? AND kind='reset' AND expires>?",
      hash,
      Date.now(),
    );
    requireThat(code, 400, 'invalid_code');
    const pass = await hashPassword(platform, password);
    const changed = await platform.db.run(
      `UPDATE users SET pass=?,verified=1 WHERE deleting=0 AND id=(
        SELECT user FROM codes WHERE hash=? AND kind='reset' AND expires>?
      )`,
      pass,
      hash,
      Date.now(),
    );
    requireThat(changed, 400, 'invalid_code');
    return c.body(null, 204);
  });

  app.post('/v1/auth/invites', async (c) => {
    const principal = await sessionPrincipal(platform, c.req.header('Authorization'));
    requireThat(principal.admin, 403, 'admin_required');
    const { email } = input(
      z.object({ email: emailAddress }),
      await c.req.json().catch(() => null),
    );
    await rateLimit(platform, 'invite-user', principal.user, 40);
    await cleanupCodes(platform);
    const token = await issueCode(platform, 'invite', email, 7 * 24 * 60 * 60 * 1000, null);
    await audit(platform, principal.user, 'invite_created', principal.device);
    if (platform.deliver) await platform.deliver(email, 'invite', token);
    return c.json({ token }, 201);
  });

  setupRoutes(app, platform);
  deviceSignIn(app, platform);
  passkeyRoutes(app, platform);
  recoveryRoutes(app, platform);
  accountRoutes(app, platform);
}
