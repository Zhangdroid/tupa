import { projectionDeltaInput, projectionDeltaPage } from '@tupa/schemas/projection-delta';
import { digest, requireThat } from '../core/platform';
import { describe, type Access } from './access';

type Entry = { key: string; revision: string };
type Snapshot = { items: Entry[]; snapshot: string };
type Saved = Snapshot & { scope: string; generation: number; until: number; cost: number };

export function visibleSnapshot(scope: string, items: Entry[]) {
  // Match the original ordered GET snapshot. Only released values contribute.
  return digest('snapshot:' + scope + ':' + items.map((item) => item.revision).join(':'));
}

function start(items: Entry[], after: string) {
  let lo = 0,
    hi = items.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (items[mid]!.key <= after) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Advance over the union of the two ordered key streams. Never compare past
// the supplied client prefix when it has more local entries.
function diff(current: Snapshot, query: ReturnType<typeof projectionDeltaInput.parse>) {
  const { since, after, known, more, limit } = query;
  const items: Entry[] = [],
    removed: string[] = [];
  if (since === current.snapshot) return { items, removed };
  let position = start(current.items, after ?? '');
  let local = 0;
  let last: string | undefined;
  for (let i = 0; i < limit && (local < known.length || !more); i++) {
    const old = known[local];
    const live = current.items[position];
    if (old && (!live || old.key < live.key)) {
      removed.push(old.key);
      local++;
      last = old.key;
    } else if (live) {
      if (old?.key !== live.key || old.revision !== live.revision) items.push(live);
      if (old?.key === live.key) local++;
      position++;
      last = live.key;
    } else break;
  }
  const pending = more || local < known.length || position < current.items.length;
  return { items, removed, ...(pending ? { next: last } : {}) };
}

// Construct once per database adapter. The server passes opaque headers and private source IDs
// here and loads the authorized page values separately. The caller authenticates before lookup and again before release.
export function deltaReader(
  load: (viewer: Access) => Promise<Entry[]>,
  hydrate?: (viewer: Access, headers: Entry[]) => Promise<Entry[]>,
) {
  const cache = new Map<string, Saved>();
  const budget = 1_000_000; // serialized UTF-16 code units
  let used = 0;
  function forget(key: string) {
    const row = cache.get(key);
    if (row) used -= row.cost;
    cache.delete(key);
  }
  async function materialize(viewer: Access, scope: string): Promise<Snapshot> {
    const now = Date.now();
    for (const [key, row] of cache) if (row.until <= now) forget(key);
    const cached = cache.get(viewer.id);
    if (cached && cached.scope === scope && cached.generation === viewer.generation) return cached;
    const items = await load(viewer);
    const snapshot = await visibleSnapshot(scope, items);
    items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const result = { items, snapshot };
    let cost = 1;
    for (const entry of items) {
      cost += JSON.stringify(entry).length;
      if (cost > budget) return result;
    }
    forget(viewer.id);
    while (cache.size >= 16 || used + cost > budget) forget(cache.keys().next().value!);
    cache.set(viewer.id, {
      scope,
      generation: viewer.generation,
      until: Math.min(viewer.expiresAt, now + 30_000),
      cost,
      ...result,
    });
    used += cost;
    return result;
  }
  return async (viewer: Access, input: unknown) => {
    const query = projectionDeltaInput.parse(input);
    const { purpose, expiresAt, scope } = await describe(viewer);
    requireThat(query.scope === scope, 403, 'projection_scope_mismatch');
    const current = await materialize(viewer, scope);
    requireThat(!query.snapshot || query.snapshot === current.snapshot, 409, 'snapshot_changed');
    const changes = diff(current, query);
    if (hydrate) changes.items = await hydrate(viewer, changes.items);
    return projectionDeltaPage.parse({
      version: 1,
      purpose,
      scope,
      expiresAt,
      snapshot: current.snapshot,
      ...changes,
    });
  };
}
