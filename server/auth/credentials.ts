import { bytes, day, digest, equal, hex, random, requireThat } from '../core/platform';
import type { Platform, Principal, Statement } from '../core/platform';

export const accessLifetime = 15 * 60 * 1000;
const refreshLifetime = 30 * day;
const localIterations = 600_000;
const workerIterations = 100_000;
const tokenPattern = /^[0-9a-f]{64}$/;

/** Stored in place of a password hash. No password matches it. */
export const passkeyOnly = 'passkey-only';
/** Changes to the sign-in need a login that is not older than this. */
export const recentLogin = 10 * 60 * 1000;

function passwordSettings(platform: Platform) {
  const iterations = platform.passwordIterations ?? localIterations;
  const pepper = platform.pepper || undefined;
  requireThat(
    iterations === localIterations || (iterations === workerIterations && pepper),
    503,
    'password_service_unavailable',
  );
  return { iterations, pepper };
}

async function derivePassword(password: string, salt: string, iterations: number, pepper?: string) {
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations },
    key,
    256,
  );
  if (!pepper) return hex(bits);
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    bytes(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return hex(await crypto.subtle.sign('HMAC', hmacKey, bits));
}

export async function hashPassword(platform: Platform, password: string) {
  const { iterations, pepper } = passwordSettings(platform);
  const salt = random();
  const hash = await derivePassword(password, salt, iterations, pepper);
  const scheme = pepper ? 'pbkdf2-sha256+hmac-sha256' : 'pbkdf2-sha256';
  return `${scheme}$${iterations}$${salt}$${hash}`;
}

export async function verifyPassword(platform: Platform, password: string, stored?: string) {
  const { iterations, pepper } = passwordSettings(platform);
  const [scheme, countText, salt, hash] = (stored ?? '').split('$');
  const count = Number(countText);
  const peppered = scheme === 'pbkdf2-sha256+hmac-sha256';
  if (
    (scheme !== 'pbkdf2-sha256' && !peppered) ||
    (peppered && !pepper) ||
    (iterations === workerIterations && !peppered) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > iterations ||
    !salt ||
    !tokenPattern.test(salt) ||
    !hash ||
    !tokenPattern.test(hash)
  ) {
    await derivePassword(password, '0'.repeat(64), iterations, pepper);
    return false;
  }
  return equal(await derivePassword(password, salt, count, peppered ? pepper : undefined), hash);
}

export async function tokenPair() {
  const accessToken = random();
  const refreshToken = random();
  const [accessHash, refreshHash] = await Promise.all([digest(accessToken), digest(refreshToken)]);
  return { accessToken, refreshToken, accessHash, refreshHash };
}

export function sessionInsert(
  user: string,
  device: string,
  pair: Awaited<ReturnType<typeof tokenPair>>,
  now: number,
  passwordHash: string,
  epoch = 0,
  verifiedKey = false,
): Statement {
  return [
    `INSERT INTO sessions(token,user,device,refresh,expires,until_ms,scope,created)
     SELECT ?,id,?,?,?,?,'session',? FROM users WHERE id=? AND pass=? AND deleting=0 AND auth_epoch=? AND (require_key=0 OR ?=1)`,
    pair.accessHash,
    device,
    pair.refreshHash,
    now + accessLifetime,
    now + refreshLifetime,
    now,
    user,
    passwordHash,
    epoch,
    Number(verifiedKey),
  ];
}

export async function findPrincipal(
  platform: Platform,
  rawToken: string,
  requestedZone?: string,
  deletionOnly = false,
): Promise<Principal> {
  requireThat(tokenPattern.test(rawToken), 401, 'invalid_token');
  return lookupPrincipal(platform, await digest(rawToken), requestedZone, deletionOnly);
}

// App credentials are a separate family. Ordinary sign-in never accepts one.
export async function appTokenPrincipal(platform: Platform, rawToken: string, zone?: string) {
  requireThat(/^app_[0-9a-f]{64}$/.test(rawToken), 401, 'invalid_token');
  return lookupPrincipal(platform, await digest(rawToken), zone, false, true);
}

// Reuse the authenticated digest without carrying raw bearer credentials into services.
export async function recheckPrincipal(platform: Platform, previous: Principal) {
  const current = await lookupPrincipal(
    platform,
    previous.token,
    previous.zoneId,
    false,
    previous.scope === 'app',
  );
  requireThat(
    current.user === previous.user &&
      current.space === previous.space &&
      current.zone === previous.zone &&
      current.scope === previous.scope &&
      current.appGrant === previous.appGrant &&
      current.appAccess === previous.appAccess,
    403,
    'access_changed',
  );
}

async function lookupPrincipal(
  platform: Platform,
  token: string,
  requestedZone: string | undefined,
  deletionOnly: boolean,
  app = false,
) {
  const now = Date.now();
  const [principal] = await platform.db.all<Omit<Principal, 'zoneId'> & { zoneId: string | null }>(
    `SELECT t.user,t.device,t.token,t.scope,t.zone,t.app_grant AS appGrant,${app ? 't.app_access AS appAccess,' : ''}s.id AS space,z.id AS zoneId,u.admin,u.verified
     FROM sessions t JOIN users u ON u.id=t.user JOIN spaces s ON s.owner=t.user
     LEFT JOIN zones p ON p.space=s.id AND p.name='Personal'
     LEFT JOIN zones z ON z.space=s.id AND z.id=coalesce(?,t.zone,p.id)
     WHERE t.token=? AND t.scope IN (${app ? "'app'" : "'session','read','write','evidence'"}) AND t.until_ms>? AND (
       (u.deleting=0 AND t.expires>?) OR (u.deleting!=0 AND ?=1 AND t.scope='session')
     )`,
    requestedZone ?? null,
    token,
    now,
    now,
    deletionOnly ? 1 : 0,
  );
  requireThat(principal, 401, 'invalid_token');
  requireThat(
    requestedZone === undefined || principal.zone === null || requestedZone === principal.zone,
    403,
    'zone_forbidden',
  );
  requireThat(principal.zoneId, 404, 'zone_not_found');
  return { ...principal, zoneId: principal.zoneId };
}

export async function sessionPrincipal(
  platform: Platform,
  authorization?: string,
  deletionOnly = false,
) {
  const match = /^Bearer ([0-9a-f]{64})$/i.exec(authorization ?? '');
  const rawToken = match?.[1];
  requireThat(rawToken, 401, 'invalid_token');
  const principal = await findPrincipal(platform, rawToken, undefined, deletionOnly);
  requireThat(principal.scope === 'session', 403, 'session_required');
  return principal;
}

export async function rateLimit(
  platform: Platform,
  action: string,
  subject: string,
  maximum: number,
) {
  const now = Date.now();
  const key = `${action}:${await digest(subject)}`;
  const [record] = await platform.db.all<{ count: number }>(
    `INSERT INTO limits(key,count,expires) VALUES (?,1,?)
     ON CONFLICT(key) DO UPDATE SET
       count=CASE WHEN expires<=? THEN 1 ELSE min(count+1,?) END,
       expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
     RETURNING count`,
    key,
    now + 15 * 60 * 1000,
    now,
    maximum + 1,
    now,
  );
  requireThat(record && record.count <= maximum, 429, 'rate_limited');
  await platform.db.run(
    'DELETE FROM limits WHERE key IN (SELECT key FROM limits WHERE expires<=? LIMIT 32)',
    now,
  );
}

export async function audit(platform: Platform, user: string, action: string, device: string) {
  await platform.db.run(
    'INSERT INTO audit(user,action,at,device) SELECT id,?,?,? FROM users WHERE id=?',
    action,
    Date.now(),
    device,
    user,
  );
}
