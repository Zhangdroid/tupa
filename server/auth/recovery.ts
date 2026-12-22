import { z } from 'zod';
import { digest, id, random, requireThat, type Platform, type Statement } from '../core/platform';
import { confirmOwner } from './ownership';
import { audit, rateLimit, sessionInsert, sessionPrincipal, tokenPair } from './credentials';
import { deviceName, emailAddress, input, passwordInput } from './validation';
import type { CloudApp } from '../api/types';

/** Accepts a code as it was shown or written down. Codes from before were 32 characters long. */
export const recoveryCode = z
  .string()
  .max(64)
  .transform((code) => code.toLowerCase().replace(/[^0-9a-f]/g, ''))
  .refine((code) => code.length === 20 || code.length === 32);

/** Six codes of 80 random bits, in groups that a person can copy from paper. */
export async function makeRecoveryCodes() {
  const codes = Array.from({ length: 6 }, () => random().slice(0, 20));
  return {
    codes: codes.map((code) => code.match(/.{4}/g)!.join('-')),
    hashes: await Promise.all(codes.map((code) => digest(code))),
  };
}

export const saveRecoveryCodes = (user: string, hashes: string[]): Statement => [
  'INSERT INTO recovery_codes(user,hash) SELECT u.id,j.value FROM users u,json_each(?) j WHERE u.id=?',
  JSON.stringify(hashes),
  user,
];

export function recoveryRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;

  // Replaces every earlier code.
  app.post('/v1/auth/recovery-codes', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    const { password } = input(
      z.object({ password: passwordInput.optional() }),
      await c.req.json().catch(() => null),
    );
    await confirmOwner(platform, p, password);
    const { codes, hashes } = await makeRecoveryCodes();
    await db.batch([
      ['DELETE FROM recovery_codes WHERE user=?', p.user],
      saveRecoveryCodes(p.user, hashes),
    ]);
    await audit(platform, p.user, 'recovery_codes_created', p.device);
    return c.json({ recoveryCodes: codes }, 201);
  });

  // A code signs in once. It never replaces the second step of a two-step account.
  app.post('/v1/auth/recover', async (c) => {
    const data = input(
      z.object({ email: emailAddress, code: recoveryCode, device: deviceName.optional() }),
      await c.req.json().catch(() => null),
    );
    await rateLimit(platform, 'recover-ip', c.req.header('CF-Connecting-IP') ?? 'local', 40);
    await rateLimit(platform, 'recover-email', data.email, 10);
    const [used] = await db.all<{ user: string }>(
      `DELETE FROM recovery_codes WHERE hash=? AND user IN
       (SELECT id FROM users WHERE email=? AND deleting=0 AND require_key=0) RETURNING user`,
      await digest(data.code),
      data.email,
    );
    requireThat(used, 401, 'invalid_code');
    const [user] = await db.all<{ pass: string; auth_epoch: number; zoneId: string }>(
      `SELECT u.pass,u.auth_epoch,z.id AS zoneId FROM users u JOIN spaces s ON s.owner=u.id
       JOIN zones z ON z.space=s.id AND z.name='Personal' WHERE u.id=?`,
      used.user,
    );
    requireThat(user, 401, 'invalid_code');
    const pair = await tokenPair();
    const now = Date.now();
    await db.batch([
      sessionInsert(used.user, data.device ?? id(), pair, now, user.pass, user.auth_epoch),
      [
        "INSERT INTO audit(user,action,at,device) SELECT user,'recovery_login',?,device FROM sessions WHERE token=?",
        now,
        pair.accessHash,
      ],
    ]);
    requireThat(
      (await db.all('SELECT 1 FROM sessions WHERE token=?', pair.accessHash)).length,
      401,
      'invalid_code',
    );
    return c.json({
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      zoneId: user.zoneId,
    });
  });
}
