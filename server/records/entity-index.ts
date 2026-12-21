import { normalizedEntityName, type EntityKind } from '@tupa/schemas/entities';
import { digest, requireThat, type DB, type Statement } from '../core/platform';

const batchSize = 64;
const pageSize = 128;
interface Pending {
  id: string;
  op: string;
  label: string;
  aliases: string;
}
type Key = [id: string, op: string, value: string, primary: number];

// Keep normalization identical to the final human review, including non-ASCII
// aliases. The database stores only zone- and type-specific comparison keys.
export async function prepareEntityKeys(db: DB, zone: string, type: EntityKind) {
  const pending = await db.all<Pending>(
    `SELECT q.id,q.op,CASE r.type WHEN 'tupa.event' THEN json_extract(r.doc,'$.payload.title')
      ELSE json_extract(r.doc,'$.payload.name') END AS label,
      coalesce(json_extract(r.doc,'$.payload.entityV1.aliases'),'[]') AS aliases
     FROM entity_key_jobs q JOIN records r ON r.zone=q.zone AND r.id=q.id AND r.op=q.op
     WHERE q.zone=? AND q.type=? AND r.deleted=0 ORDER BY q.id LIMIT ?`,
    zone,
    type,
    batchSize + 1,
  );
  if (!pending.length) return;
  const keys: Key[] = [],
    ready: [string, string][] = [];
  for (const row of pending.slice(0, batchSize)) {
    const primary = normalizedEntityName(row.label);
    const aliases = JSON.parse(row.aliases) as string[];
    const names = [...new Set([primary, ...aliases.map(normalizedEntityName)])].filter(Boolean);
    for (let i = 0; i < names.length; i += 128) {
      const chunk = await Promise.all(
        names
          .slice(i, i + 128)
          .map(async (name): Promise<Key> => [
            row.id,
            row.op,
            await digest(JSON.stringify(['entity:v1', zone, type, name])),
            Number(name === primary),
          ]),
      );
      keys.push(...chunk);
    }
    ready.push([row.id, row.op]);
    if (keys.length >= 1024) break;
  }
  // An edit, restore or deletion invalidates the queued operation in its own
  // transaction. Concurrent readers can race to populate it safely.
  const writes: Statement[] = [];
  for (let i = 0; i < keys.length; i += 256) {
    writes.push([
      `INSERT INTO entity_keys(zone,type,id,value,is_name)
       SELECT q.zone,q.type,q.id,json_extract(k.value,'$[2]'),json_extract(k.value,'$[3]')
       FROM json_each(?) k CROSS JOIN entity_key_jobs q
       WHERE q.zone=? AND q.type=? AND q.id=json_extract(k.value,'$[0]') AND q.op=json_extract(k.value,'$[1]')`,
      JSON.stringify(keys.slice(i, i + 256)),
      zone,
      type,
    ]);
  }
  writes.push([
    `DELETE FROM entity_key_jobs WHERE zone=? AND type=? AND (id,op) IN (
       SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))`,
    zone,
    type,
    JSON.stringify(ready),
  ]);
  await db.batch(writes);
  if (ready.length < pending.length) return pending[ready.length - 1]!.id;
}

type Match = { first: string; second: string; basis: 'name' | 'alias' };
export async function indexedPairs(
  db: DB,
  zone: string,
  type: EntityKind,
  seq: number,
  after?: string,
) {
  const cursor = async (a: string, b: string) =>
    a + '.' + b + '.' + (await digest(JSON.stringify(['duplicates:v2', zone, type, seq, a, b])));
  const [a, b] = after?.split('.') ?? ['-', ''];
  if (after) requireThat(a && b && after === (await cursor(a, b)), 409, 'preview_changed');
  const resume = await prepareEntityKeys(db, zone, type);
  if (resume) return { pairs: [], next: await cursor('-', resume) };
  let key = '';
  if (a !== '-') {
    const [last] = await db.all<{ value: string }>(
      `SELECT x.value FROM entity_keys x JOIN entity_keys y ON x.zone=y.zone AND x.type=y.type AND x.value=y.value
      WHERE x.zone=? AND x.type=? AND x.id=? AND y.id=? ORDER BY x.value LIMIT 1`,
      zone,
      type,
      a!,
      b!,
    );
    requireThat(last, 409, 'preview_changed');
    key = last.value;
  }
  // Seek in (key, first, second) order. Only the smallest shared key emits
  // a pair, even if its primary name and several aliases all overlap.
  const hits = await db.all<Match>(
    `SELECT a.id AS first,b.id AS second,
    CASE WHEN (a.is_name=1 AND b.is_name=1) OR EXISTS (
      SELECT 1 FROM entity_keys x JOIN entity_keys y ON x.zone=y.zone AND x.type=y.type AND x.value=y.value
      WHERE x.zone=a.zone AND x.type=a.type AND x.id=a.id AND y.id=b.id AND x.is_name=1 AND y.is_name=1)
    THEN 'name' ELSE 'alias' END AS basis
    FROM entity_keys a INDEXED BY entity_by_key CROSS JOIN entity_keys b INDEXED BY entity_by_key
    WHERE a.zone=? AND a.type=? AND (a.value,a.id)>=(?,?)
      AND b.zone=a.zone AND b.type=a.type AND b.value=a.value
      AND b.id>CASE WHEN a.value=? AND a.id=? THEN ? ELSE a.id END
      AND NOT EXISTS (
       SELECT 1 FROM entity_keys x JOIN entity_keys y ON x.zone=y.zone AND x.type=y.type AND x.value=y.value
       WHERE x.zone=a.zone AND x.type=a.type AND x.id=a.id AND y.id=b.id AND x.value<a.value)
    ORDER BY a.value,a.id,b.id LIMIT ?`,
    zone,
    type,
    key,
    a!,
    key,
    a!,
    b!,
    pageSize + 1,
  );
  const pairs = hits.slice(0, pageSize);
  const last = pairs.at(-1);
  return hits.length > pageSize && last
    ? { pairs, next: await cursor(last.first, last.second) }
    : { pairs };
}
