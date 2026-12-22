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
