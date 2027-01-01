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

const joinedZone = `SELECT m.zone,m.role,o.name FROM zone_members m JOIN zones z ON z.id=m.zone
  JOIN spaces s ON s.id=z.space JOIN users o ON o.id=s.owner WHERE m.user=? AND o.deleting=0`;

// This route is mounted only behind the account session gate. The cursor
// includes both IDs because restoring a zone preserves the original record IDs.
export function ownerDirectory(me: CloudApp, db: DB) {
  me.get('/records', async (c) => {
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const { type, limit, after, shared } = query.parse(c.req.query());
    const { space, user } = c.get('principal');
    // Read first: what is written after it only shows as news the next time. A device then asks for
    // the zones that have some, instead of all of them.
    const latest =
      shared &&
      !after &&
      (await db.all<{ zone: string; seq: number | null; mark: string | null }>(
        `WITH joined AS (${joinedZone})
         SELECT z.id AS zone,c.seq,m.mark FROM zones z
         LEFT JOIN changes c ON c.seq=(SELECT max(seq) FROM changes WHERE zone=z.id)
         LEFT JOIN change_marks m ON m.seq=c.seq
         WHERE z.space=? OR z.id IN (SELECT zone FROM joined)`,
        user,
        space,
      ));
    // The page and its ownership labels must describe the same snapshot, even if
    // someone leaves during a read. A missing label means the reader owns the zone.
    const rows = await db.all<{
      doc: string;
      zone: string;
      role: string | null;
      name: string | null;
    }>(
      `WITH joined AS (${joinedZone} AND ?=1)
       SELECT r.doc,r.zone,j.role,j.name FROM records r LEFT JOIN joined j ON j.zone=r.zone
       WHERE r.zone IN (SELECT id FROM zones WHERE space=? UNION SELECT zone FROM joined)
       AND r.type=? AND r.deleted=0 AND (r.zone,r.id)>(?,?)
       ORDER BY r.zone,r.id LIMIT ?`,
      user,
      Number(shared === '1'),
      space,
      type,
      after?.[0] ?? '',
      after?.[1] ?? '',
      limit + 1,
    );
    const zones: Record<string, unknown> | undefined = shared ? {} : undefined;
    const items = rows.slice(0, limit).map(({ doc, zone, role, name }) => {
      if (zones && role) zones[zone] = { role, owner: { name } };
      return upgrade(JSON.parse(doc) as CloudRecord);
    });
    const last = items.at(-1);
    return c.json({
      ...(zones ? { zones } : {}),
      ...(latest
        ? {
            latest: Object.fromEntries(latest.map(({ zone, seq }) => [zone, seq ?? 0])),
            checkpoints: Object.fromEntries(
              latest.flatMap(({ zone, mark }) => (mark ? [[zone, mark]] : [])),
            ),
          }
        : {}),
      items,
      next: rows.length > limit && last ? last.zoneId + '.' + last.id : null,
    });
  });
}
