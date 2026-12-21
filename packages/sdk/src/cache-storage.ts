import { hash, uuid } from '@tupa/schemas';
import type { TupaClient } from './index';
import type { AssetEndpoint, AssetInfo } from './large-assets';
import type { OfflineSQLite, ReplicaScope } from './offline';

export const blockSize = 1024 * 1024;

export function cacheAsset({ hash: key, size }: AssetInfo, limit: number) {
  if (!Number.isSafeInteger(size) || size < 0 || size > limit) throw Error('invalid_asset_size');
  return { hash: hash.parse(key), size };
}

export function cacheScope(input: ReplicaScope) {
  const origin = new URL(input.origin);
  if (
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    (origin.protocol !== 'https:' &&
      !(
        origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
      )) ||
    typeof input.accountId !== 'string' ||
    !input.accountId.trim() ||
    input.grantId !== undefined
  )
    throw Error('invalid_cache_scope');
  return {
    origin: origin.origin,
    accountId: input.accountId,
    zoneId: uuid.parse(input.zoneId),
  };
}

export type CacheRequest = Pick<AssetEndpoint, 'fetch' | 'signal'>;

export async function authorizeCache(
  client: TupaClient,
  scope: ReplicaScope,
  { signal, fetch: transport = fetch }: CacheRequest,
) {
  const provider = client.syncProvider(scope);
  const credentials = client.credentials;
  const token = credentials.accessToken;
  function guard() {
    signal?.throwIfAborted();
    if (client.credentials !== credentials || client.credentials.accessToken !== token)
      throw Error('session_changed');
  }
  guard();
  if ((await provider.pull(0, 1)).zoneId !== scope.zoneId) throw Error('zone_mismatch');
  guard();
  const endpoint: AssetEndpoint = {
    origin: scope.origin,
    zoneId: scope.zoneId,
    token,
    ...(signal && { signal }),
    fetch: (url: RequestInfo | URL, init?: RequestInit) => {
      guard();
      return transport(url, init);
    },
  };
  return { guard, endpoint };
}

export function atomicCache<T>(db: OfflineSQLite, work: () => T) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// Node's original database is dedicated to one scope. Shared SQLite databases
// always include a bound scope in every metadata query, including eviction.
export function cacheSpace(db: OfflineSQLite, limit: number, scope?: string) {
  const table = scope === undefined ? 'downloads' : 'tupa_cache_v1';
  const where = scope === undefined ? '1' : 'scope=?';
  const args = scope === undefined ? [] : [scope];
  db.exec(`CREATE TABLE IF NOT EXISTS tupa_cache_pins_v1 (
    generation TEXT PRIMARY KEY
  );
  CREATE TRIGGER IF NOT EXISTS tupa_unpin_${table} AFTER DELETE ON ${table}
  BEGIN
    DELETE FROM tupa_cache_pins_v1 WHERE generation=OLD.generation;
  END;`);
  const pinned =
    'EXISTS(SELECT 1 FROM tupa_cache_pins_v1 p WHERE p.generation=' + table + '.generation)';
  function usage() {
    const row = db.all(
      `SELECT count(*) AS entries,
      coalesce(sum(CASE WHEN ready THEN size ELSE 0 END),0) AS readyBytes,
      coalesce(sum(CASE WHEN ready THEN 0 ELSE received END),0) AS partialBytes,
      coalesce(sum(CASE WHEN ${pinned} THEN size ELSE 0 END),0) AS pinnedBytes
      FROM ${table} WHERE ${where}`,
      ...args,
    )[0]!;
    const readyBytes = Number(row.readyBytes);
    const pinnedBytes = Number(row.pinnedBytes);
    return {
      entries: Number(row.entries),
      readyBytes,
      partialBytes: Number(row.partialBytes),
      pinnedBytes,
      reclaimableBytes: readyBytes - pinnedBytes,
    };
  }
  function bounded(count: number) {
    if (!Number.isSafeInteger(count) || count < 1 || count > 100)
      throw Error('invalid_cache_budget');
    return count;
  }
  return {
    usage,
    entries(maxEntries: number, after?: string) {
      return db
        .all(
          `SELECT hash,size,received,ready,touched,${pinned} AS pinned FROM ${table}
        WHERE ${where} AND hash>? ORDER BY hash LIMIT ?`,
          ...args,
          after === undefined ? '' : hash.parse(after),
          bounded(maxEntries),
        )
        .map((row) => ({
          hash: String(row.hash),
          size: Number(row.size),
          received: Number(row.received),
          ready: !!row.ready,
          pinned: !!row.pinned,
          touched: Number(row.touched),
        }));
    },
    pin(input: AssetInfo, value: boolean) {
      const asset = cacheAsset(input, limit);
      if (typeof value !== 'boolean') throw Error('invalid_pin');
      return atomicCache(db, () => {
        const row = db.all(
          `SELECT generation FROM ${table} WHERE ${where} AND hash=? AND size=? AND ready=1`,
          ...args,
          asset.hash,
          asset.size,
        )[0];
        if (!row) throw Error('cache_miss');
        db.run(
          value
            ? 'INSERT OR IGNORE INTO tupa_cache_pins_v1(generation) VALUES(?)'
            : 'DELETE FROM tupa_cache_pins_v1 WHERE generation=?',
          String(row.generation),
        );
      });
    },
    remove(input: AssetInfo) {
      const asset = cacheAsset(input, limit);
      return atomicCache(db, () => {
        db.run(
          `DELETE FROM ${table} WHERE ${where} AND hash=? AND size=? AND NOT ${pinned}`,
          ...args,
          asset.hash,
          asset.size,
        );
        return db.all('SELECT changes() AS changed')[0]!.changed === 1;
      });
    },
    trim({ keepBytes, maxEntries }: { keepBytes: number; maxEntries: number }) {
      if (!Number.isSafeInteger(keepBytes) || keepBytes < 0) throw Error('invalid_cache_budget');
      bounded(maxEntries);
      return atomicCache(db, () => {
        const { readyBytes, pinnedBytes } = usage();
        let remaining = readyBytes;
        let removed = 0;
        for (const row of db.all(
          `SELECT generation,size FROM ${table} WHERE ${where} AND ready=1 AND NOT ${pinned} ORDER BY touched,hash LIMIT ?`,
          ...args,
          maxEntries,
        )) {
          if (remaining <= keepBytes) break;
          db.run(
            `DELETE FROM ${table} WHERE ${where} AND generation=?`,
            ...args,
            String(row.generation),
          );
          remaining -= Number(row.size);
          removed++;
        }
        return { removed, remaining, more: remaining > Math.max(keepBytes, pinnedBytes) };
      });
    },
  };
}
