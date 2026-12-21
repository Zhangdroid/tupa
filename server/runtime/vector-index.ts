import { vectorClock, type VectorStamp } from '../storage/local-vector-clock';
import type { DB } from '../core/platform';
import type { VectorLookup } from '../memory/search';
import { setImmediate } from 'node:timers/promises';

interface Version {
  count: number;
  last: number;
}
interface Block {
  ids: Float64Array;
  values: Float32Array;
}
interface Index extends Version {
  stamp: VectorStamp;
  blocks: Block[];
  bytes: number;
}
interface Hit {
  part: number;
  similarity: number;
}

function normalized(input: number[], dimension: number) {
  if (input.length !== dimension || !input.every(Number.isFinite)) throw Error('invalid_embedding');
  const length = Math.hypot(...input);
  if (!Number.isFinite(length)) throw Error('invalid_embedding');
  return Float32Array.from(input, (x) => (length ? x / length : 0));
}
function compare(a: Hit, b: Hit) {
  return b.similarity - a.similarity || b.part - a.part;
}

function score(block: Block, query: Float32Array, hits: Hit[]) {
  for (let i = 0; i < block.ids.length; i++) {
    let similarity = 0;
    const start = i * query.length;
    for (let j = 0; j < query.length; j++) similarity += query[j]! * block.values[start + j]!;
    if (similarity <= 0.28) continue;
    const part = block.ids[i]!;
    // Keep the exact top 60 across blocks. Reject worse candidates without
    // allocating an object or sorting a complete block of dense matches.
    const last = hits[59];
    if (
      last &&
      (similarity < last.similarity || (similarity === last.similarity && part <= last.part))
    )
      continue;
    const hit = { part, similarity };
    let low = 0,
      high = hits.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (compare(hit, hits[mid]!) < 0) high = mid;
      else low = mid + 1;
    }
    hits.splice(low, 0, hit);
    if (hits.length > 60) hits.pop();
  }
}

// A flat index for standalone installations. Parts are append-only with AUTOINCREMENT
// IDs, and revisions remove the old parts. Never reuse an index after a deletion.
export function vectorIndex(mib: string): VectorLookup {
  if (!/^[1-9]\d*$/.test(mib) || !Number.isSafeInteger(Number(mib) * 1024 * 1024))
    throw Error('invalid_vector_index_size');
  const budget = Number(mib) * 1024 * 1024;
  const stores = new WeakMap<DB, Map<string, Index>>();
  return async ({ db, zone, model, type, vector }) => {
    const query = normalized(vector, vector.length);
    const key = JSON.stringify([zone, model, type, vector.length]);
    const cache = stores.get(db) ?? new Map<string, Index>();
    stores.set(db, cache);
    const hits: Hit[] = [];
    const from =
      ` FROM memory_parts p JOIN records r ON r.zone=p.zone AND r.id=p.id
      WHERE p.zone=? AND p.model=? AND p.vector IS NOT NULL AND r.deleted=0` +
      (type ? ' AND r.type=?' : '');
    const args = [zone, model, ...(type ? [type] : [])];
    async function version(before?: number) {
      const [row] = await db.all<Version>(
        'SELECT count(*) AS count,coalesce(max(p.part_id),0) AS last' +
          from +
          (before === undefined ? '' : ' AND p.part_id<=?'),
        ...args,
        ...(before === undefined ? [] : [before]),
      );
      return row!;
    }
    const readStamp = vectorClock(db, zone);
    const stamp = readStamp?.();
    let previous = cache.get(key);
    if (
      !stamp ||
      stamp.epoch !== previous?.stamp.epoch ||
      stamp.external !== previous.stamp.external ||
      stamp.resets !== previous.stamp.resets
    )
      previous = undefined;
    // Only append-only writes can reuse a prefix. With no writes, skip both
    // count-and-join scans over the entire zone.
    const current: Version =
      previous && previous.stamp.inserts === stamp?.inserts ? previous : await version();
    if (previous && current.last > previous.last) {
      const prefix = await version(previous.last);
      if (prefix.last !== previous.last || prefix.count !== previous.count) previous = undefined;
    }
    const blocks = previous ? [...previous.blocks] : [];
    const bytes = current.count * (8 + 4 * vector.length);
    const keep = !!stamp && bytes <= budget;
    let ticks = 0;
    async function evaluate(block: Block) {
      score(block, query, hits);
      ticks += block.values.length;
      if (ticks >= 1_000_000) {
        ticks = 0;
        await setImmediate();
      }
    }
    for (const block of blocks) await evaluate(block);
    let last = previous?.last ?? 0;
    let count = previous?.count ?? 0;
    while (last < current.last) {
      const rows = await db.all<{ part: number; vector: string }>(
        'SELECT p.part_id AS part,p.vector' +
          from +
          ' AND p.part_id>? AND p.part_id<=? ORDER BY p.part_id LIMIT 128',
        ...args,
        last,
        current.last,
      );
      if (!rows.length) throw Error('vector_index_changed');
      const block = {
        ids: new Float64Array(rows.length),
        values: new Float32Array(rows.length * vector.length),
      };
      for (const [i, row] of rows.entries()) {
        block.ids[i] = row.part;
        block.values.set(normalized(JSON.parse(row.vector), query.length), i * query.length);
        last = row.part;
      }
      count += rows.length;
      await evaluate(block);
      if (keep) blocks.push(block);
      await setImmediate();
    }
    if (count !== current.count) throw Error('vector_index_changed');
    if (stamp && readStamp) {
      const end = readStamp();
      if (
        !end ||
        end.epoch !== stamp.epoch ||
        end.external !== stamp.external ||
        end.inserts !== stamp.inserts ||
        end.resets !== stamp.resets
      )
        throw Error('vector_index_changed');
    } else {
      const end = await version();
      if (end.last !== current.last || end.count !== count) throw Error('vector_index_changed');
    }
    cache.delete(key);
    if (keep && stamp && count) {
      let used = bytes;
      for (const entry of cache.values()) used += entry.bytes;
      for (const [scope, entry] of cache) {
        if (used <= budget) break;
        used -= entry.bytes;
        cache.delete(scope);
      }
      cache.set(key, { count, last, blocks, bytes, stamp });
    }
    return { hits, truncated: false };
  };
}
