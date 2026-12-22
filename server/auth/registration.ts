import { z } from 'zod';
import { digest, equal, id, requireThat, type Platform, type Statement } from '../core/platform';
import { admitJoiner, invitedQuota, joinerCondition, memberInsert } from '../sharing/members';
import { sessionInsert, tokenPair } from './credentials';
import { deviceName, displayName, emailAddress, tokenInput } from './validation';

/** Who wants an account, and what lets them have one. */
export const applicant = z.object({
  email: emailAddress,
  name: displayName.optional(),
  device: deviceName.optional(),
  invite: tokenInput.optional(),
  /** The secret of a link into a zone. The new person is a member of it at once. */
  join: tokenInput.optional(),
  bootstrap: z.string().min(1).max(1024).optional(),
});
export type Applicant = z.infer<typeof applicant>;

/** Checks the setup key, ticket or invitation. Creating the account checks them once more. */
export async function admit(platform: Platform, data: Applicant) {
  const configured = platform.bootstrap;
  const ticket = data.bootstrap?.match(/^setup_([a-f0-9]{64})$/)?.[1];
  const ticketHash = ticket ? await digest(ticket) : null;
  const bootstrap = ticketHash
    ? !!(
        await platform.db.all(
          "SELECT 1 FROM codes WHERE kind='setup' AND hash=? AND expires>?",
          ticketHash,
          Date.now(),
        )
      ).length
    : configured && data.bootstrap
      ? equal(await digest(configured), await digest(data.bootstrap))
      : false;
  requireThat(!data.bootstrap || bootstrap, 403, 'invalid_bootstrap');
  const joinHash = !bootstrap && data.join ? await admitJoiner(platform, data.join) : null;
  if (joinHash) return { bootstrap, ticketHash, inviteHash: null, joinHash };
  const mode = bootstrap ? 'open' : data.invite ? 'invite' : platform.registration;
  requireThat(mode !== 'closed', 403, 'registration_closed');
  requireThat(mode !== 'invite' || data.invite, 403, 'invite_required');

  const inviteHash = mode === 'invite' && data.invite ? await digest(data.invite) : null;
  if (inviteHash) {
    const [valid] = await platform.db.all(
      "SELECT hash FROM codes WHERE hash=? AND kind='invite' AND email=? AND expires>?",
      inviteHash,
      data.email,
      Date.now(),
    );
    requireThat(valid, 403, 'invalid_invite');
  }
  return { bootstrap, ticketHash, inviteHash, joinHash };
}

/** Creates the account and its first session. `extra` runs in the same transaction. */
export async function createAccount(
  platform: Platform,
  data: Applicant,
  admission: Awaited<ReturnType<typeof admit>>,
  pass: string,
  user = id(),
  extra: Statement[] = [],
) {
  const { bootstrap, ticketHash, inviteHash, joinHash } = admission;
  const quota = platform.initialQuotaBytes ?? 1024 ** 3;
  const space = id();
  const zoneId = id();
  const deviceId = data.device ?? id();
  const pair = await tokenPair();
  const now = Date.now();
  await platform.db.batch([
    [
      `INSERT INTO users(id,email,pass,name,admin,quota,created)
       SELECT ?,?,?,?,NOT EXISTS(SELECT 1 FROM installation),?,?
       WHERE (?=0 OR NOT EXISTS(SELECT 1 FROM installation))
       AND (? IS NULL OR EXISTS(SELECT 1 FROM codes WHERE kind='setup' AND hash=? AND expires>?))
       AND (? IS NULL OR EXISTS (
         SELECT 1 FROM codes WHERE hash=? AND kind='invite' AND email=? AND expires>?
       ))${joinHash ? ` AND ${joinerCondition}` : ''} ON CONFLICT(email) DO NOTHING`,
      user,
      data.email,
      pass,
      data.name ?? data.email.split('@')[0] ?? data.email,
      joinHash ? Math.min(quota, invitedQuota) : quota,
      now,
      Number(bootstrap),
      ticketHash,
      ticketHash,
      now,
      inviteHash,
      inviteHash,
      data.email,
      now,
      ...(joinHash ? [joinHash, now] : []),
    ],
    ["DELETE FROM codes WHERE kind='setup' AND EXISTS(SELECT 1 FROM installation)"],
    ['INSERT INTO spaces(id,owner) SELECT ?,id FROM users WHERE id=?', space, user],
    [
      "INSERT INTO zones(id,space,name) SELECT ?,id,'Personal' FROM spaces WHERE id=?",
      zoneId,
      space,
    ],
    sessionInsert(user, deviceId, pair, now, pass),
    ...(joinHash ? [memberInsert(joinHash, user, now)] : []),
    ...extra,
    [
      "INSERT INTO audit(user,action,at,device) SELECT id,'register',?,? FROM users WHERE id=?",
      now,
      deviceId,
      user,
    ],
    ['DELETE FROM codes WHERE hash=? AND EXISTS(SELECT 1 FROM users WHERE id=?)', inviteHash, user],
  ]);
  const [created] = await platform.db.all('SELECT id FROM users WHERE id=?', user);
  requireThat(created, 409, 'registration_conflict');
  return { accessToken: pair.accessToken, refreshToken: pair.refreshToken, zoneId };
}
