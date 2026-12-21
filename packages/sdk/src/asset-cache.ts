import { activeGeneration, lockSchema, scopeKey } from './access-lock';
import { assetHash } from './assets';
import {
  authorizeCache,
  blockSize,
  cacheAsset,
  cacheScope,
  cacheSpace,
  type CacheRequest,
} from './cache-storage';
import type { TupaClient } from './index';
import { downloadAsset, type AssetInfo } from './large-assets';
import type { OfflineSQLite, ReplicaScope } from './offline';
import { uuid7 } from './uuid';

export interface AssetCache extends ReturnType<typeof cacheSpace> {
  status(asset: AssetInfo): { ready: boolean; received: number };
  fetch(client: TupaClient, asset: AssetInfo, options?: CacheRequest): Promise<AssetInfo>;
  read(asset: AssetInfo, maxBytes: number): Promise<ArrayBuffer>;
  stream(
    asset: AssetInfo,
    write: (chunk: Uint8Array, offset: number) => Promise<void>,
  ): Promise<void>;
}

const limit = 32 * blockSize;

/** Uses the caller's private SQLite connection and a bounded WebCrypto digest. */
export function sqliteAssetCache(connection: OfflineSQLite, input: ReplicaScope): AssetCache {
  const scope = cacheScope(input);
  const key = JSON.stringify(scope);
  const replica = scopeKey(scope);
  connection.exec(lockSchema);
  const generation = activeGeneration(connection, replica);
  function check() {
    if (activeGeneration(connection, replica) !== generation) throw Error('replica_locked');
  }
  // Include the space controls and stale handles held by another screen.
  const db: OfflineSQLite = {
    exec: (sql) => connection.exec(sql),
    all(sql, ...args) {
      check();
      return connection.all(sql, ...args);
    },
    run(sql, ...args) {
      check();
      connection.run(sql, ...args);
    },
  };
  db.exec(`CREATE TABLE IF NOT EXISTS tupa_cache_v1 (
    scope TEXT NOT NULL, hash TEXT NOT NULL, generation TEXT UNIQUE NOT NULL, size INTEGER NOT NULL,
    received INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0, touched INTEGER NOT NULL,
    body BLOB, PRIMARY KEY(scope,hash)
  );
  CREATE INDEX IF NOT EXISTS tupa_cache_age_v1 ON tupa_cache_v1(scope,ready,touched,hash);`);
  function entry(asset: AssetInfo) {
    const row = db.all(
      'SELECT size,generation,received,ready FROM tupa_cache_v1 WHERE scope=? AND hash=?',
      key,
      asset.hash,
    )[0];
    if (!row) return undefined;
    if (row.size !== asset.size) throw Error('cache_size_mismatch');
    return {
      generation: String(row.generation),
      ready: !!row.ready,
      received: Number(row.received),
    };
  }
  async function verify(asset: AssetInfo, bytes: Uint8Array<ArrayBuffer>) {
    if ((await assetHash(bytes.buffer)) !== asset.hash) throw Error('cache_corrupt');
  }
  function unchanged(asset: AssetInfo, generation: string) {
    if (entry(asset)?.generation !== generation) throw Error('cache_changed');
  }
  async function read(input: AssetInfo, maxBytes: number) {
    const asset = cacheAsset(input, limit);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < asset.size)
      throw Error('cache_read_too_large');
    const item = entry(asset);
    if (!item?.ready) throw Error('cache_miss');
    const row = db.all(
      `SELECT body FROM tupa_cache_v1 WHERE scope=? AND generation=?
      AND ready=1 AND received=size AND typeof(body)='blob' AND length(body)=?`,
      key,
      item.generation,
      asset.size,
    )[0];
    if (!(row?.body instanceof Uint8Array) || row.body.length !== asset.size)
      throw Error('cache_corrupt');
    const bytes = new Uint8Array(row.body);
    await verify(asset, bytes);
    unchanged(asset, item.generation);
    db.run(
      'UPDATE tupa_cache_v1 SET touched=? WHERE scope=? AND generation=?',
      Date.now(),
      key,
      item.generation,
    );
    return bytes.buffer;
  }
  return {
    ...cacheSpace(db, limit, key),
    status(input) {
      const item = entry(cacheAsset(input, limit));
      return { ready: item?.ready ?? false, received: item?.received ?? 0 };
    },
    read,
    async stream(input, write) {
      const bytes = await read(input, limit);
      for (let offset = 0; offset < bytes.byteLength; offset += blockSize) {
        check();
        // Isolate the rest of the verified snapshot from mutations by the sink.
        await write(new Uint8Array(bytes.slice(offset, offset + blockSize)), offset);
      }
    },
    async fetch(client, input, options = {}) {
      const asset = cacheAsset(input, limit);
      check();
      const { guard: session, endpoint } = await authorizeCache(client, scope, options);
      function guard() {
        check();
        session();
      }
      guard();
      db.run(
        'INSERT OR IGNORE INTO tupa_cache_v1(scope,hash,generation,size,touched) VALUES(?,?,?,?,?)',
        key,
        asset.hash,
        uuid7(),
        asset.size,
        Date.now(),
      );
      const item = entry(asset);
      if (!item) throw Error('cache_changed');
      if (item.ready) {
        await read(asset, limit);
        guard();
        return asset;
      }
      const body = new Uint8Array(asset.size);
      await downloadAsset(endpoint, asset, async (chunk, position) => {
        guard();
        body.set(chunk, position);
      });
      guard();
      await verify(asset, body);
      guard();
      // A failed transfer leaves only a zero-byte reservation. Removal changes
      // the generation so even a previously verified late writer cannot publish.
      db.run(
        `UPDATE tupa_cache_v1 SET body=?,received=size,ready=1,touched=?
        WHERE scope=? AND generation=? AND ready=0`,
        body,
        Date.now(),
        key,
        item.generation,
      );
      unchanged(asset, item.generation);
      return asset;
    },
  };
}
