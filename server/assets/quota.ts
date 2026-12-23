import type { Platform } from '../core/platform';

/**
 * The most an account may keep in files. Whoever runs the server is held back only by the storage
 * itself, because the disk or the bill is theirs. Everyone else has the quota of their account.
 */
export async function quotaOf({ db, fileLimit, sandbox }: Platform, user: string) {
  const [account] = await db.all<{ quota: number; admin: number; space: string }>(
    'SELECT u.quota,u.admin,s.id AS space FROM users u JOIN spaces s ON s.owner=u.id WHERE u.id=?',
    user,
  );
  if (!account) return 0;
  // A sandbox often shares its disk or free plan with the real server next to it.
  if (!account.admin || !fileLimit || sandbox) return account.quota;
  const [stored] = await db.all<{ everyone: number; own: number }>(
    `SELECT coalesce(sum(b.size),0) AS everyone,
     coalesce(sum(CASE WHEN z.space=? THEN b.size END),0) AS own
     FROM blobs b JOIN zones z ON z.id=b.zone`,
    account.space,
  );
  const { everyone, own } = stored!;
  // Without an answer from the disk the account keeps what it always may.
  const limit = await fileLimit(everyone).catch(() => 0);
  return Math.max(account.quota, own + Math.max(0, Math.floor(limit - everyone)));
}

/** The same for whoever owns a zone, since files of all its members count for the owner. */
export async function quotaOfZone(platform: Platform, zone: string) {
  const [owner] = await platform.db.all<{ id: string }>(
    'SELECT s.owner AS id FROM zones z JOIN spaces s ON s.id=z.space WHERE z.id=?',
    zone,
  );
  return owner ? quotaOf(platform, owner.id) : 0;
}
