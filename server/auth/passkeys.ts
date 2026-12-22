import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  bytes,
  digest,
  id,
  random,
  requireThat,
  type Platform,
  type Principal,
} from '../core/platform';
import { z } from 'zod';
import {
  passkeyOnly,
  rateLimit,
  recentLogin,
  sessionInsert,
  sessionPrincipal,
  tokenPair,
} from './credentials';
import { displayName, passwordInput, tokenInput } from './validation';
import { confirmOwner } from './ownership';
import { makeRecoveryCodes, recoveryCode, saveRecoveryCodes } from './recovery';
import { admit, applicant, createAccount } from './registration';
import type { CloudApp } from '../api/types';

type Pending = {
  kind: string;
  user: string | null;
  epoch: number | null;
  device: string;
  challenge: string;
  session_hash: string | null;
};
const transaction = z.object({ transaction: tokenInput });
const reply = transaction.extend({
  response: z.object({ id: z.string().min(1).max(2048) }).loose(),
});
const lifetime = 3 * 60 * 1000;

function rp(platform: Platform) {
  requireThat(platform.origin, 503, 'passkey_origin_required');
  const url = new URL(platform.origin);
  requireThat(
    url.origin === platform.origin &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost')),
    503,
    'invalid_passkey_origin',
  );
  return { expectedRPID: url.hostname, expectedOrigin: url.origin, requireUserVerification: true };
}
async function remember(platform: Platform, pending: Pending) {
  const token = random(),
    now = Date.now();
  await platform.db.batch([
    [
      'DELETE FROM ceremonies WHERE token IN (SELECT token FROM ceremonies WHERE expires<=? LIMIT 64)',
      now,
    ],
    [
      'INSERT INTO ceremonies(token,kind,challenge,user,epoch,device,session_hash,expires) VALUES(?,?,?,?,?,?,?,?)',
      await digest(token),
      pending.kind,
      pending.challenge,
      pending.user,
      pending.epoch,
      pending.device,
      pending.session_hash,
      now + lifetime,
    ],
  ]);
  return token;
}
async function take(platform: Platform, token: string) {
  const [pending] = await platform.db.all<Pending>(
    'DELETE FROM ceremonies WHERE token=? AND expires>? RETURNING kind,user,epoch,device,challenge,session_hash',
    await digest(token),
    Date.now(),
  );
  requireThat(pending, 401, 'invalid_ceremony');
  return pending;
}
export async function beginLogin(
  platform: Platform,
  device: string,
  user?: { id: string; auth_epoch: number },
) {
  const allowed = user
    ? await platform.db.all<{ id: string }>('SELECT id FROM passkeys WHERE user=?', user.id)
    : [];
  const options = await generateAuthenticationOptions({
    rpID: rp(platform).expectedRPID,
    userVerification: 'required',
    allowCredentials: allowed,
    timeout: lifetime,
  });
  const token = await remember(platform, {
    kind: user ? 'second' : 'direct',
    user: user?.id ?? null,
    device,
    epoch: user?.auth_epoch ?? null,
    session_hash: null,
    challenge: options.challenge,
  });
  return { next: 'passkey', transaction: token, options };
}
async function recent(platform: Platform, p: Principal, password?: string) {
  const pass = await confirmOwner(platform, p, password);
  const [user] = await platform.db.all<{ email: string; auth_epoch: number }>(
    `SELECT u.email,u.auth_epoch FROM users u JOIN sessions t ON t.user=u.id WHERE t.token=? AND t.created>? AND u.deleting=0`,
    p.token,
    Date.now() - recentLogin,
  );
  requireThat(user, 403, 'recent_login_required');
  return { ...user, passkeyOnly: pass === passkeyOnly };
}
const registrationOptions = (
  platform: Platform,
  user: { id: string; email: string },
  excludeCredentials: { id: string }[] = [],
) =>
  generateRegistrationOptions({
    rpName: 'Tupa',
    rpID: rp(platform).expectedRPID,
    userName: user.email,
    userID: bytes(user.id),
    attestationType: 'none',
    excludeCredentials,
    timeout: lifetime,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
async function verifiedCredential(platform: Platform, challenge: string, response: unknown) {
  const result = await verifyRegistrationResponse({
    ...rp(platform),
    expectedChallenge: challenge,
    response: response as RegistrationResponseJSON,
  }).catch(() => null);
  requireThat(result?.verified && result.registrationInfo.userVerified, 401, 'invalid_passkey');
  const { id, publicKey, counter } = result.registrationInfo.credential;
  return { id, publicKey: btoa(String.fromCharCode(...publicKey)), counter };
}
export function passkeyRoutes(app: CloudApp, platform: Platform) {
  const { db } = platform;
  const auth = app.basePath('/v1/auth/passkeys');
  auth.get('/', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    const [row] = await db.all<{ require_key: number; pass: string; codes: number }>(
      `SELECT require_key,pass,(SELECT count(*) FROM recovery_codes WHERE user=users.id) AS codes
       FROM users WHERE id=?`,
      p.user,
    );
    const keys = await db.all(
      'SELECT id,label,created FROM passkeys WHERE user=? ORDER BY created',
      p.user,
    );
    return c.json({
      keys,
      requireBoth: !!row?.require_key,
      hasPassword: row?.pass !== passkeyOnly,
      recoveryCodes: row?.codes ?? 0,
    });
  });
  auth.post('/register/options', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    const { password } = z.object({ password: passwordInput.optional() }).parse(await c.req.json());
    const user = await recent(platform, p, password);
    const excludeCredentials = await db.all<{ id: string }>(
      'SELECT id FROM passkeys WHERE user=?',
      p.user,
    );
    requireThat(excludeCredentials.length < 10, 409, 'passkey_limit');
    const options = await registrationOptions(
      platform,
      { id: p.user, email: user.email },
      excludeCredentials,
    );
    const token = await remember(platform, {
      kind: 'register',
      user: p.user,
      device: p.device,
      epoch: user.auth_epoch,
      challenge: options.challenge,
      session_hash: p.token,
    });
    return c.json({ transaction: token, options });
  });
  auth.post('/register/verify', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    const data = reply.extend({ label: displayName.default('Passkey') }).parse(await c.req.json());
    const pending = await take(platform, data.transaction);
    requireThat(
      pending.kind === 'register' && pending.user === p.user && pending.session_hash === p.token,
      401,
      'invalid_ceremony',
    );
    const key = await verifiedCredential(platform, pending.challenge, data.response);
    requireThat(
      await db.run(
        `INSERT OR IGNORE INTO passkeys(id,user,public_key,counter,label,created)
      SELECT ?,u.id,?,?,?,? FROM sessions t JOIN users u ON t.user=u.id WHERE t.token=? AND t.expires>? AND u.deleting=0 AND u.auth_epoch=?
      AND (SELECT count(*) FROM passkeys WHERE user=u.id)<10`,
        key.id,
        key.publicKey,
        key.counter,
        data.label,
        Date.now(),
        p.token,
        Date.now(),
        pending.epoch,
      ),
      409,
      'registration_conflict',
    );
    return c.json({ id: key.id }, 201);
  });
  // Creates an account that has a passkey and no password.
  auth.post('/signup/options', async (c) => {
    const data = applicant.parse(await c.req.json());
    await rateLimit(platform, 'register-ip', c.req.header('CF-Connecting-IP') ?? 'local', 40);
    await admit(platform, data);
    // Check first, so that a refused person keeps no useless passkey.
    const taken = await db.all('SELECT 1 FROM users WHERE email=?', data.email);
    requireThat(!taken.length, 409, 'registration_conflict');
    const user = id();
    const options = await registrationOptions(platform, { id: user, email: data.email });
    const token = await remember(platform, {
      kind: 'signup:' + data.email,
      // The account does not exist yet, so its future id takes the place of the device.
      user: null,
      device: user,
      epoch: null,
      session_hash: null,
      challenge: options.challenge,
    });
    return c.json({ transaction: token, options });
  });
  auth.post('/signup/verify', async (c) => {
    const data = applicant
      .extend({ ...reply.shape, label: displayName.default('Passkey') })
      .parse(await c.req.json());
    const pending = await take(platform, data.transaction);
    requireThat(pending.kind === 'signup:' + data.email, 401, 'invalid_ceremony');
    const admission = await admit(platform, data);
    const key = await verifiedCredential(platform, pending.challenge, data.response);
    requireThat(
      !(await db.all('SELECT 1 FROM passkeys WHERE id=?', key.id)).length,
      409,
      'registration_conflict',
    );
    const { codes, hashes } = await makeRecoveryCodes();
    const user = pending.device;
    const credentials = await createAccount(platform, data, admission, passkeyOnly, user, [
      [
        'INSERT INTO passkeys(id,user,public_key,counter,label,created) SELECT ?,id,?,?,?,? FROM users WHERE id=?',
        key.id,
        key.publicKey,
        key.counter,
        data.label,
        Date.now(),
        user,
      ],
      saveRecoveryCodes(user, hashes),
    ]);
    return c.json({ ...credentials, recoveryCodes: codes }, 201);
  });
  auth.post('/login/options', async (c) => {
    await rateLimit(platform, 'key-login', c.req.header('CF-Connecting-IP') ?? 'local', 120);
    return c.json(await beginLogin(platform, id()));
  });
  auth.post('/login/verify', async (c) => {
    const data = reply.parse(await c.req.json());
    const pending = await take(platform, data.transaction);
    const [key] = await db.all<{
      user: string;
      public_key: string;
      counter: number;
      pass: string;
      auth_epoch: number;
      require_key: number;
      zoneId: string;
    }>(
      `SELECT k.user,k.public_key,k.counter,u.pass,u.auth_epoch,u.require_key,z.id AS zoneId FROM passkeys k JOIN users u ON u.id=k.user
       JOIN spaces s ON s.owner=u.id JOIN zones z ON z.space=s.id AND z.name='Personal' WHERE k.id=? AND u.deleting=0`,
      data.response.id,
    );
    requireThat(
      key &&
        ((pending.kind === 'direct' && !key.require_key) ||
          (pending.kind === 'second' &&
            pending.user === key.user &&
            pending.epoch === key.auth_epoch)),
      401,
      'invalid_passkey',
    );
    const response = data.response as unknown as AuthenticationResponseJSON;
    const handle = response.response?.userHandle;
    requireThat(
      handle === btoa(key.user).replace(/=+$/, '') || (!handle && pending.kind === 'second'),
      401,
      'invalid_passkey',
    );
    const result = await verifyAuthenticationResponse({
      ...rp(platform),
      expectedChallenge: pending.challenge,
      response,
      credential: {
        id: data.response.id,
        publicKey: Uint8Array.from(atob(key.public_key), (ch) => ch.charCodeAt(0)),
        counter: key.counter,
      },
    }).catch(() => null);
    requireThat(result?.verified && result.authenticationInfo.userVerified, 401, 'invalid_passkey');
    requireThat(
      await db.run(
        'UPDATE passkeys SET counter=? WHERE id=? AND user=? AND counter=?',
        result.authenticationInfo.newCounter,
        data.response.id,
        key.user,
        key.counter,
      ),
      401,
      'invalid_passkey',
    );
    const pair = await tokenPair(),
      now = Date.now();
    await db.batch([
      sessionInsert(key.user, pending.device, pair, now, key.pass, key.auth_epoch, true),
      [
        "INSERT INTO audit(user,action,at,device) SELECT user,'passkey_login',?,device FROM sessions WHERE token=?",
        now,
        pair.accessHash,
      ],
    ]);
    requireThat(
      (await db.all('SELECT 1 FROM sessions WHERE token=?', pair.accessHash)).length,
      401,
      'invalid_passkey',
    );
    return c.json({
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      zoneId: key.zoneId,
    });
  });
  auth.post('/policy', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    const { password, requireBoth } = z
      .object({ password: passwordInput.optional(), requireBoth: z.boolean() })
      .parse(await c.req.json());
    const user = await recent(platform, p, password);
    requireThat(!user.passkeyOnly, 409, 'password_required');
    const { codes, hashes } = requireBoth ? await makeRecoveryCodes() : { codes: [], hashes: [] };
    const operation = random();
    await db.batch([
      [
        `UPDATE users SET require_key=?, auth_epoch=auth_epoch+1, security_action=? WHERE id=? AND auth_epoch=?
        AND EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>?)
        AND (?=0 OR EXISTS(SELECT 1 FROM passkeys WHERE user=users.id))`,
        Number(requireBoth),
        operation,
        p.user,
        user.auth_epoch,
        p.token,
        Date.now(),
        Number(requireBoth),
      ],
      [
        'DELETE FROM recovery_codes WHERE user IN (SELECT id FROM users WHERE id=? AND security_action=?)',
        p.user,
        operation,
      ],
      [
        `INSERT INTO recovery_codes(user,hash) SELECT u.id,j.value FROM users u,json_each(?) j WHERE u.id=? AND u.security_action=?`,
        JSON.stringify(hashes),
        p.user,
        operation,
      ],
    ]);
    requireThat(
      (await db.all('SELECT 1 FROM users WHERE id=? AND security_action=?', p.user, operation))
        .length,
      409,
      'passkey_required',
    );
    return c.json({ recoveryCodes: codes });
  });
  auth.post('/remove', async (c) => {
    const p = await sessionPrincipal(platform, c.req.header('Authorization'));
    const { password, id: keyId } = z
      .object({ password: passwordInput.optional(), id: z.string().max(2048) })
      .parse(await c.req.json());
    const user = await recent(platform, p, password);
    requireThat(
      await db.run(
        `DELETE FROM passkeys WHERE user=? AND id=? AND EXISTS(
      SELECT 1 FROM users WHERE id=? AND auth_epoch=? AND ((require_key=0 AND pass!=?) OR (SELECT count(*) FROM passkeys WHERE user=?)>1)
      AND EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>?))`,
        p.user,
        keyId,
        p.user,
        user.auth_epoch,
        passkeyOnly,
        p.user,
        p.token,
        Date.now(),
      ),
      409,
      'cannot_remove_key',
    );
    return c.body(null, 204);
  });
  auth.post('/recover', async (c) => {
    const data = transaction.extend({ code: recoveryCode }).parse(await c.req.json());
    const pending = await take(platform, data.transaction);
    requireThat(pending.kind === 'second' && pending.user, 401, 'invalid_ceremony');
    await rateLimit(platform, 'recover', pending.user, 5);
    const marker = random();
    await db.batch([
      [
        `UPDATE users SET require_key=0,auth_epoch=auth_epoch+1,security_action=? WHERE id=? AND require_key=1 AND auth_epoch=?
        AND EXISTS(SELECT 1 FROM recovery_codes WHERE hash=? AND user=users.id)`,
        marker,
        pending.user,
        pending.epoch,
        await digest(data.code),
      ],
      [
        'DELETE FROM recovery_codes WHERE user IN (SELECT id FROM users WHERE id=? AND security_action=?)',
        pending.user,
        marker,
      ],
      [
        'DELETE FROM passkeys WHERE user IN (SELECT id FROM users WHERE id=? AND security_action=?)',
        pending.user,
        marker,
      ],
    ]);
    requireThat(
      (await db.all('SELECT 1 FROM users WHERE id=? AND security_action=?', pending.user, marker))
        .length,
      401,
      'invalid_code',
    );
    return c.body(null, 204);
  });
}
