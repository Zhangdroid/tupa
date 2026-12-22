import { requireThat, type DB, type Statement } from '../core/platform';
import type { Access } from './access';
import { definitionFor } from './catalog';

type Header = { key: string; revision: string; source?: string };
type Row = Header & { source: string };
type Load = (viewer: Access, ids: string[]) => Promise<{ source: string; item: Header }[]>;

async function affected(db: DB, viewer: Access, since: number) {
  const { zone, purpose } = viewer;
  const { types, link } = definitionFor(purpose);
  if (since === 0)
    return db.all<{ id: string }>(
      'SELECT id FROM records WHERE zone=? AND deleted=0 AND type IN (SELECT value FROM json_each(?))',
      zone,
      JSON.stringify(types),
    );
  // A label edit, deletion or restoration changes every selected reference.
  // SQL identifiers and JSON paths come solely from the built-in catalog.
  const linked = link
    ? ` UNION SELECT r.id FROM changes c JOIN records r ON
      r.zone=c.zone AND r.type='${link.type}' AND json_extract(r.doc,'$.payload.${link.field}.${link.reference}')=c.id
      WHERE c.zone=? AND c.seq>?`
    : '';
  return db.all<{ id: string }>(
    `SELECT DISTINCT r.id FROM changes c JOIN records r ON r.zone=c.zone AND r.id=c.id
     WHERE c.zone=? AND c.seq>? AND r.type IN (SELECT value FROM json_each(?))` + linked,
    zone,
    since,
    JSON.stringify(types),
    ...(link ? [zone, since] : []),
  );
}

// The grant is the unit of invalidation. Revoking it also cascades to its
// checkpoint and opaque entries. A stale worker cannot overwrite a newer head.
export function projectionIndex(db: DB, load: Load) {
  const current = 'EXISTS(SELECT 1 FROM projection_heads WHERE grant_id=? AND writer=?)';
  async function refresh(viewer: Access, since: number) {
    const { id, zone, generation } = viewer;
    const writer = crypto.randomUUID();
    const changes = await affected(db, viewer, since);
    const writes: Statement[] = [
      [
        `INSERT INTO projection_heads(grant_id,generation,writer)
       SELECT id,?,? FROM projection_grants WHERE id=? AND zone=? AND expires>unixepoch('subsec')*1000
         AND (SELECT coalesce(max(seq),0) FROM changes WHERE zone=?)=?
       ON CONFLICT(grant_id) DO UPDATE SET generation=excluded.generation,writer=excluded.writer
         WHERE projection_heads.generation<excluded.generation`,
        generation,
        writer,
        id,
        zone,
        zone,
        generation,
      ],
    ];
    // Keep each D1 parameter small. The checkpoint and all changed metadata
    // commit in one atomic batch. Failed reads and interrupted batches can retry.
    for (let offset = 0; offset < changes.length; offset += 100) {
      const ids = changes.slice(offset, offset + 100).map((row) => row.id);
      const active = await load(viewer, ids);
      const rows = active.map(({ source, item }) => [source, item.key, item.revision]);
      writes.push([
        `DELETE FROM projection_index WHERE grant_id=? AND source IN (SELECT value FROM json_each(?)) AND ${current}`,
        id,
        JSON.stringify(ids),
        id,
        writer,
      ]);
      if (rows.length)
        writes.push([
          `INSERT INTO projection_index(grant_id,source,key,revision)
         SELECT ?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]')
         FROM json_each(?) WHERE ${current}`,
          id,
          JSON.stringify(rows),
          id,
          writer,
        ]);
    }
    await db.batch(writes);
  }
  return {
    async headers(this: void, viewer: Access) {
      const head = async () =>
        (
          await db.all<{ generation: number }>(
            'SELECT generation FROM projection_heads WHERE grant_id=?',
            viewer.id,
          )
        )[0]?.generation;
      const since = await head();
      if (since !== viewer.generation) {
        await refresh(viewer, since ?? 0);
        requireThat((await head()) === viewer.generation, 409, 'snapshot_changed');
      }
      // Source order preserves the existing GET snapshot fingerprint.
      return db.all<Row>(
        'SELECT source,key,revision FROM projection_index WHERE grant_id=? ORDER BY source',
        viewer.id,
      );
    },
    async hydrate(this: void, viewer: Access, headers: Header[]) {
      if (!headers.length) return [];
      const rows = await load(
        viewer,
        headers.map((entry) => {
          requireThat(entry.source, 409, 'snapshot_changed');
          return entry.source;
        }),
      );
      const visible = new Map(rows.map(({ item }) => [item.key, item]));
      return headers.map(({ key, revision }) => {
        const item = visible.get(key);
        requireThat(item && item.revision === revision, 409, 'snapshot_changed');
        return item;
      });
    },
  };
}
