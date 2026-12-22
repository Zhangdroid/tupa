import { kind, uuid, upgrade, type CloudRecord } from '@tupa/schemas';
import { z } from 'zod';
import type { CloudApp } from '../api/types';
import { requireThat, type DB } from '../core/platform';
import { count } from './query';

const query = z.strictObject({
  type: kind,
  /** Also zones of other people that this person has joined. */
  shared: z.literal('1').optional(),
  limit: count,
  after: z
    .string()
    .transform((value) => value.split('.'))
    .pipe(z.tuple([uuid, uuid]))
    .optional(),
});

const joinedZone = `SELECT m.zone FROM zone_members m JOIN zones z ON z.id=m.zone
  JOIN spaces s ON s.id=z.space JOIN users o ON o.id=s.owner WHERE m.user=? AND o.deleting=0`;

// This route is mounted only behind the account session gate. The cursor
// includes both IDs because restoring a zone preserves the original record IDs.
export function ownerDirectory(me: CloudApp, db: DB) {
  me.get('/records', async (c) => {
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const { type, limit, after, shared } = query.parse(c.req.query());
    const { space, user } = c.get('principal');
    const rows = await db.all<{ doc: string }>(
      `SELECT r.doc FROM records r WHERE r.zone IN (
         SELECT id FROM zones WHERE space=? UNION SELECT zone FROM (${joinedZone}) WHERE ?=1)
       AND r.type=? AND r.deleted=0 AND (r.zone,r.id)>(?,?)
       ORDER BY r.zone,r.id LIMIT ?`,
      space,
      user,
      Number(shared === '1'),
      type,
      after?.[0] ?? '',
      after?.[1] ?? '',
      limit + 1,
    );
    const items = rows.slice(0, limit).map((row) => upgrade(JSON.parse(row.doc) as CloudRecord));
    const last = items.at(-1);
    let zones: Record<string, unknown> | undefined;
    if (shared) {
      const joined = await db.all<{ zone: string; role: string; name: string }>(
        `SELECT m.zone,m.role,o.name FROM zone_members m JOIN zones z ON z.id=m.zone
         JOIN spaces s ON s.id=z.space JOIN users o ON o.id=s.owner
         WHERE m.user=? AND m.zone IN (SELECT value FROM json_each(?))`,
        user,
        JSON.stringify(items.map(({ zoneId }) => zoneId)),
      );
      zones = Object.fromEntries(
        joined.map(({ zone, role, name }) => [zone, { role, owner: { name } }]),
      );
    }
    return c.json({
      ...(zones ? { zones } : {}),
      items,
      next: rows.length > limit && last ? last.zoneId + '.' + last.id : null,
    });
  });
}
