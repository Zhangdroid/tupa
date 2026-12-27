import { serverPeople } from '@tupa/schemas/people';
import type { CloudApp } from '../api/types';
import { Failure, requireThat, type Platform } from '../core/platform';
import { confirmOwner, eraseFiles } from './ownership';
import { audit, recheckPrincipal } from './credentials';
import { photoResponse } from '../assets/pictures';
import { confirmation, input } from './validation';

/** The accounts on this server, for its administrator. It never shows what someone keeps here. */
export function peopleRoutes(me: CloudApp, platform: Platform) {
  const { db } = platform;
  me.use('/people/*', async (c, next) => {
    requireThat(c.get('principal').admin, 403, 'admin_required');
    await next();
  });

  me.get('/people', async (c) => {
    const p = c.get('principal');
    requireThat(p.admin, 403, 'admin_required');
    const people = await db.all<{
      id: string;
      name: string;
      email: string;
      admin: number;
      createdAt: number;
      deleting: number;
      photo: string | null;
      face: string | null;
      bytes: number;
      sharing: number;
    }>(
      `SELECT u.id,u.name,u.email,u.admin,u.created AS createdAt,u.deleting,
       (SELECT id FROM user_photos WHERE user=u.id) AS photo,
       (SELECT value FROM user_settings WHERE user=u.id AND key='face') AS face,
       (SELECT coalesce(sum(b.size),0) FROM spaces s JOIN zones z ON z.space=s.id
        JOIN blobs b ON b.zone=z.id WHERE s.owner=u.id) AS bytes,
       (SELECT count(DISTINCT m.zone) FROM spaces s JOIN zones z ON z.space=s.id
        JOIN zone_members m ON m.zone=z.id WHERE s.owner=u.id) AS sharing
       FROM users u ORDER BY u.admin DESC,u.created DESC,u.id`,
    );
    // Only zones that the administrator owns or is in. Where else someone is, is not theirs to know.
    const between = await db.all<{
      user: string;
      id: string;
      title: string | null;
      joinedAt: number;
      own: number;
    }>(
      `SELECT CASE WHEN z.space=? THEN m.user ELSE s.owner END AS user,
       m.zone AS id,m.joined AS joinedAt,z.space=? AS own,
       CASE WHEN json_type(r.doc,'$.payload.title')='text' THEN json_extract(r.doc,'$.payload.title')
            WHEN json_type(r.doc,'$.payload.name')='text' THEN json_extract(r.doc,'$.payload.name') END AS title
       FROM zone_members m JOIN zones z ON z.id=m.zone JOIN spaces s ON s.id=z.space
       LEFT JOIN records r ON r.zone=m.zone AND r.id=m.record
       WHERE z.space=? OR m.user=? ORDER BY m.joined,m.zone`,
      p.space,
      p.space,
      p.space,
      p.user,
    );
    const shared = Map.groupBy(between, (row) => row.user);
    const items = people.map(({ admin, deleting, ...person }) => {
      const both = shared.get(person.id) ?? [];
      const zones = both.filter(({ own }) => own);
      return {
        ...person,
        admin: !!admin,
        leaving: !!deleting,
        zones: zones.map(({ id, title, joinedAt }) => ({ id, title, joinedAt })),
        losing: both.filter(({ own }) => !own).map(({ id, title }) => ({ id, title })),
        // An invitation makes the account and the membership in the same moment.
        through: zones.find(({ joinedAt }) => joinedAt === person.createdAt)?.id ?? null,
      };
    });
    await recheckPrincipal(platform, p);
    return c.json(serverPeople.parse({ items }));
  });

  me.get('/people/:id/photo', async (c) => {
    const [photo] = await db.all<{ id: string; type: string; data: string }>(
      'SELECT id,type,data FROM user_photos WHERE user=?',
      c.req.param('id'),
    );
    requireThat(photo, 404, 'not_found');
    await recheckPrincipal(platform, c.get('principal'));
    return photoResponse(c, photo);
  });

  /**
   * Erases an account and everything it owns, as if the person had deleted it. They lose access at
   * once, also when a running upload or the storage makes the caller come back to finish.
   */
  me.delete('/people/:id', async (c) => {
    const p = c.get('principal');
    const user = c.req.param('id');
    const { password } = input(confirmation, await c.req.json().catch(() => null));
    const confirmed = await confirmOwner(platform, p, password);
    const [person] = await db.all<{ admin: number; space: string }>(
      'SELECT u.admin,s.id AS space FROM users u JOIN spaces s ON s.owner=u.id WHERE u.id=?',
      user,
    );
    requireThat(person, 404, 'person_not_found');
    requireThat(!person.admin, 403, 'administrator_stays');
    const leaving = 'EXISTS(SELECT 1 FROM users WHERE id=? AND deleting=1)';
    // Confirm the same administrator session and password inside the batch,
    // including retries of an interrupted removal.
    try {
      await db.batch([
        [
          `INSERT INTO change_set_guard(valid) SELECT EXISTS(
           SELECT 1 FROM sessions a JOIN users o ON o.id=a.user
           WHERE a.token=? AND a.user=? AND a.scope='session' AND o.pass=?
             AND min(a.expires,a.until_ms)>unixepoch('subsec')*1000
             AND o.admin=1 AND o.deleting=0)`,
          p.token,
          p.user,
          confirmed,
        ],
        ['UPDATE users SET deleting=1 WHERE id=? AND admin=0', user],
        [`DELETE FROM sessions WHERE user=? AND ${leaving}`, user, user],
        // Any link of an administrator makes accounts, and they may still have one of a zone they left.
        [
          `DELETE FROM zone_invites WHERE ${leaving} AND zone IN(
           SELECT z.id FROM zones z JOIN spaces s ON s.id=z.space
           JOIN users o ON o.id=s.owner WHERE o.admin=1)`,
          user,
        ],
        // So does an invitation to their address.
        [
          `DELETE FROM codes WHERE ${leaving} AND email=(SELECT email FROM users WHERE id=?)`,
          user,
          user,
        ],
      ]);
    } catch (error) {
      if (String(error).includes('change_set_stale')) throw new Failure(401, 'invalid_token');
      throw error;
    }
    const [state] = await db.all<{ uploading: number }>(
      `SELECT EXISTS(SELECT 1 FROM asset_objects a JOIN zones z ON z.id=a.zone
         WHERE z.space=? AND a.pending=1 AND a.expires>?) AS uploading
       FROM users WHERE id=? AND deleting=1`,
      person.space,
      Date.now(),
      user,
    );
    requireThat(state, 401, 'invalid_token');
    // What is written after the files are erased would stay behind.
    requireThat(!state.uploading, 409, 'deletion_blocked');
    await eraseFiles(platform, person.space);
    await db.run('DELETE FROM users WHERE id=? AND deleting=1', user);
    await audit(platform, p.user, 'person_removed', p.device);
    return c.body(null, 204);
  });
}
