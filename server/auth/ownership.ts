import { requireThat } from '../core/platform';
import type { Platform, Principal } from '../core/platform';
import { passkeyOnly, rateLimit, recentLogin, verifyPassword } from './credentials';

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
      // Read one page without sorting the entire account. Published files
      // come first, followed by leftover upload objects without a blob.
      const objects = await platform.db.all<{ key: string; zone: string; hash: string | null }>(
        `SELECT coalesce(b.storage_key,b.zone||'/'||b.hash) AS key,b.zone,b.hash
         FROM blobs b JOIN zones z ON z.id=b.zone WHERE z.space=?
         UNION ALL
         SELECT a.key,a.zone,NULL FROM asset_objects a JOIN zones z ON z.id=a.zone
         WHERE z.space=? AND NOT EXISTS(SELECT 1 FROM blobs b WHERE b.storage_key=a.key)
         LIMIT 100`,
        space,
        space,
      );
      if (!objects.length) break;
      // Object stores can fail partway through a page. Retire only the
      // completed prefix and keep the remaining keys available for retry.
      const removed: typeof objects = [];
      try {
        if (platform.storage.deleteMany) {
          await platform.storage.deleteMany(objects.map(({ key }) => key));
          removed.push(...objects);
        } else {
          for (const entry of objects) {
            await platform.storage.delete(entry.key);
            removed.push(entry);
          }
        }
      } finally {
        if (removed.length)
          await platform.db.batch([
            [
              `DELETE FROM asset_objects WHERE key IN (SELECT value FROM json_each(?))
               AND zone IN (SELECT id FROM zones WHERE space=?)`,
              JSON.stringify(removed.map(({ key }) => key)),
              space,
            ],
            [
              `DELETE FROM blobs WHERE (zone,hash) IN (
                 SELECT json_extract(value,'$.zone'),json_extract(value,'$.hash') FROM json_each(?)
               ) AND zone IN (SELECT id FROM zones WHERE space=?)`,
              JSON.stringify(
                removed
                  .filter(({ hash }) => hash !== null)
                  .map(({ zone, hash }) => ({ zone, hash })),
              ),
              space,
            ],
          ]);
      }
    }
  } catch {
    requireThat(false, 503, 'deletion_incomplete');
  }
}
