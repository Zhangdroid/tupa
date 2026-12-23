import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import {
  deviceClaimInput,
  deviceKey,
  devicePreviewInput,
  deviceSessionInput,
  deviceSignInInput,
} from '@tupa/schemas/device-sign-in';
import { day, digest, id, random, requireThat, type Platform } from '../core/platform';
import { accessLifetime, rateLimit, recentLogin, sessionPrincipal } from './credentials';
import { input } from './validation';
import type { CloudApp, CloudEnv } from '../api/types';

// Every use extends the sign-in, so an app in regular use never signs out.
const idleLifetime = 90 * day;
// Long enough to open the app on a phone, too short for a photo of the code to matter.
const pairingLifetime = 3 * 60 * 1000;
const cookieName = 'tupa_device';
const cookiePath = '/v1/auth';

function cookieOptions(platform: Platform) {
  return {
    path: cookiePath,
    httpOnly: true,
    sameSite: 'Strict' as const,
    // A plain HTTP origin is only possible on the owner's own computer.
    secure: !platform.origin?.startsWith('http://'),
  };
}

export function forgetDeviceCookie(c: Context<CloudEnv>, platform: Platform) {
  if (getCookie(c, cookieName)) deleteCookie(c, cookieName, cookieOptions(platform));
}

export function deviceSignIn(app: CloudApp, platform: Platform) {
  const { db } = platform;

  // Turns a fresh login into the sign-in that every app on this device shares.
  app.post('/v1/auth/device', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    const { cookie, label } = input(deviceSignInInput, await c.req.json().catch(() => null));
    const key = 'device_' + random();
    const now = Date.now();
    const expiresAt = now + idleLifetime;
    requireThat(
      await db.run(
        `UPDATE sessions SET refresh=?,until_ms=?,label=?
         WHERE token=? AND scope='session' AND parent IS NULL AND refresh IS NOT NULL AND expires>?
         AND EXISTS(SELECT 1 FROM users WHERE id=sessions.user AND deleting=0)`,
        await digest(key),
        expiresAt,
        label ?? null,
        p.token,
        now,
      ),
      409,
      'login_required',
    );
    if (!cookie) return c.json({ deviceKey: key, expiresAt }, 201);
    setCookie(c, cookieName, key, { ...cookieOptions(platform), maxAge: idleLifetime / 1000 });
    return c.json({ expiresAt }, 201);
  });

  // Several apps, tabs and extensions may call this at once. Nothing rotates,
  // so none of them can sign another one out.
  app.post('/v1/auth/device/session', async (c) => {
    const body = input(deviceSessionInput, await c.req.json().catch(() => null));
    const cookie = body.deviceKey ? undefined : getCookie(c, cookieName);
    // Browsers name the caller's site. Only pages of this server may use the cookie.
    const site = c.req.header('Sec-Fetch-Site');
    requireThat(!cookie || !site || site === 'same-origin', 403, 'cross_site_request');
    const key = deviceKey.safeParse(body.deviceKey ?? cookie);
    requireThat(key.success, 401, 'invalid_token');
    const parent = await digest(key.data);
    const accessToken = random();
    const access = await digest(accessToken);
    const now = Date.now();
    const expiresAt = now + accessLifetime;
    const until = now + idleLifetime;
    await db.batch([
      [
        `UPDATE sessions SET until_ms=? WHERE refresh=? AND scope='session' AND until_ms>?
         AND EXISTS(SELECT 1 FROM users WHERE id=sessions.user AND deleting=0)`,
        until,
        parent,
        now,
      ],
      // The original login time is kept: a new access token is not a recent login.
      [
        `INSERT INTO sessions(token,user,device,expires,until_ms,scope,created,parent)
         SELECT ?,s.user,s.device,?,s.until_ms,'session',s.created,s.token FROM sessions s
         JOIN users u ON u.id=s.user AND u.deleting=0
         WHERE s.refresh=? AND s.scope='session' AND s.until_ms>?`,
        access,
        expiresAt,
        parent,
        now,
      ],
      [
        `DELETE FROM sessions WHERE expires<=? AND parent IN
         (SELECT s.token FROM sessions s JOIN users u ON u.id=s.user AND u.deleting=0
          WHERE s.refresh=? AND s.scope='session')`,
        now,
        parent,
      ],
    ]);
    const [issued] = await db.all<{ zoneId: string }>(
      `SELECT z.id AS zoneId FROM sessions t JOIN spaces s ON s.owner=t.user
       JOIN zones z ON z.space=s.id AND z.name='Personal' WHERE t.token=?`,
      access,
    );
    if (!issued && cookie) forgetDeviceCookie(c, platform);
    if (!issued) return c.json({ error: 'invalid_token' }, 401);
    if (cookie)
      setCookie(c, cookieName, key.data, {
        ...cookieOptions(platform),
        maxAge: idleLifetime / 1000,
      });
    return c.json({ accessToken, zoneId: issued.zoneId, expiresAt });
  });

  // A signed-in device shows the code as a QR code, and the next one claims it.
  app.post('/v1/auth/device/pair', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    await rateLimit(platform, 'pair-user', p.user, 60);
    const code = 'pair_' + random();
    const now = Date.now();
    const expiresAt = now + pairingLifetime;
    await db.batch([
      [
        'DELETE FROM ceremonies WHERE token IN (SELECT token FROM ceremonies WHERE expires<=? LIMIT 64)',
        now,
      ],
      [
        `INSERT INTO ceremonies(token,kind,challenge,user,epoch,device,session_hash,expires)
         SELECT ?,'pair','',u.id,u.auth_epoch,s.device,coalesce(s.parent,s.token),?
         FROM sessions s JOIN users u ON u.id=s.user AND u.deleting=0 WHERE s.token=?`,
        await digest(code),
        expiresAt,
        p.token,
      ],
    ]);
    return c.json({ code, expiresAt }, 201);
  });

  // Names the account before someone signs in to it, because a stranger can send a code of their own.
  app.post('/v1/auth/device/preview', async (c) => {
    const { code } = input(devicePreviewInput, await c.req.json().catch(() => null));
    await rateLimit(platform, 'pair-ip', c.req.header('CF-Connecting-IP') ?? 'local', 60);
    const now = Date.now();
    const [found] = await db.all<{ name: string; email: string; expiresAt: number }>(
      `SELECT u.name,u.email,c.expires AS expiresAt FROM ceremonies c
       JOIN users u ON u.id=c.user AND u.deleting=0 AND u.auth_epoch=c.epoch
       JOIN sessions s ON s.token=c.session_hash AND s.until_ms>?
       WHERE c.token=? AND c.kind='pair' AND c.expires>?`,
      now,
      await digest(code),
      now,
    );
    requireThat(found, 400, 'invalid_code');
    return c.json(found);
  });

  app.post('/v1/auth/device/claim', async (c) => {
    const { code, label, cookie } = input(deviceClaimInput, await c.req.json().catch(() => null));
    // Another website must not sign this browser in to an account of its choice.
    const site = c.req.header('Sec-Fetch-Site');
    requireThat(!cookie || !site || site === 'same-origin', 403, 'cross_site_request');
    await rateLimit(platform, 'pair-ip', c.req.header('CF-Connecting-IP') ?? 'local', 60);
    const key = 'device_' + random();
    const now = Date.now();
    const expiresAt = now + idleLifetime;
    const [hash, refresh, token] = await Promise.all([
      digest(code),
      digest(key),
      // Nobody receives this access token. The first one comes from the device key.
      digest(random()),
    ]);
    await db.batch([
      // Scanning a code is never a recent login, so whoever photographs the code
      // cannot change passkeys, the password or the sign-in policy.
      [
        `INSERT INTO sessions(token,user,device,refresh,expires,until_ms,scope,created,label)
         SELECT ?,u.id,?,?,?,?,'session',min(s.created,?),? FROM ceremonies c
         JOIN users u ON u.id=c.user AND u.deleting=0 AND u.auth_epoch=c.epoch
         JOIN sessions s ON s.token=c.session_hash AND s.until_ms>?
         WHERE c.token=? AND c.kind='pair' AND c.expires>?`,
        token,
        id(),
        refresh,
        now,
        expiresAt,
        now - recentLogin,
        label ?? null,
        now,
        hash,
        now,
      ],
      ["DELETE FROM ceremonies WHERE token=? AND kind='pair'", hash],
      [
        "INSERT INTO audit(user,action,at,device) SELECT user,'device_paired',?,device FROM sessions WHERE token=?",
        now,
        token,
      ],
    ]);
    const claimed = await db.all('SELECT 1 FROM sessions WHERE token=?', token);
    requireThat(claimed.length, 400, 'invalid_code');
    if (cookie) {
      // The new cookie replaces the old one, so end the sign-in that nobody could reach any more.
      const earlier = deviceKey.safeParse(getCookie(c, cookieName));
      if (earlier.success) {
        const old = await digest(earlier.data);
        const same = `FROM sessions s JOIN sessions o ON o.user=s.user AND o.device=s.device
                      WHERE o.refresh=? AND s.scope='session'`;
        await db.batch([
          [
            `INSERT INTO audit(user,action,at,device) SELECT s.user,'logout',?,s.device ${same} LIMIT 1`,
            now,
            old,
          ],
          [`DELETE FROM sessions WHERE token IN (SELECT s.token ${same})`, old],
        ]);
      }
      setCookie(c, cookieName, key, { ...cookieOptions(platform), maxAge: idleLifetime / 1000 });
      return c.json({ expiresAt }, 201);
    }
    return c.json({ deviceKey: key, expiresAt }, 201);
  });
}
