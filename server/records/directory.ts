import { kind, uuid, upgrade, type CloudRecord } from '@tupa/schemas';
import { z } from 'zod';
import type { CloudApp } from '../api/types';
import { requireThat, type DB } from '../core/platform';
import { count } from './query';

const query = z.strictObject({
  type: kind,
  limit: count,
  after: z
    .string()
    .transform((value) => value.split('.'))
    .pipe(z.tuple([uuid, uuid]))
    .optional(),
});

// This route is mounted only behind the account session gate. The cursor
// includes both IDs because restoring a zone preserves the original record IDs.
export function ownerDirectory(me: CloudApp, db: DB) {
  me.get('/records', async (c) => {
    requireThat(Object.values(c.req.queries()).every((values) => values?.length === 1));
    const { type, limit, after } = query.parse(c.req.query());
    const rows = await db.all<{ doc: string }>(
      `SELECT r.doc FROM records r WHERE r.zone IN (SELECT id FROM zones WHERE space=?)
       AND r.type=? AND r.deleted=0 AND (r.zone,r.id)>(?,?)
       ORDER BY r.zone,r.id LIMIT ?`,
      c.get('principal').space,
      type,
      after?.[0] ?? '',
      after?.[1] ?? '',
      limit + 1,
    );
    const items = rows.slice(0, limit).map((row) => upgrade(JSON.parse(row.doc) as CloudRecord));
    const last = items.at(-1);
    return c.json({
      items,
      next: rows.length > limit && last ? last.zoneId + '.' + last.id : null,
    });
  });
}
