/// <reference types="node" />
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hash, uuid } from '@tupa/schemas';
import type { TupaClient } from '../index';
import { assetCapabilities, downloadAsset, type AssetInfo } from '../large-assets';
import type { ReplicaScope } from '../offline';

const blockSize = 1024 * 1024;
const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
function assetInfo({ hash: key, size }: AssetInfo) {
  if (!Number.isSafeInteger(size) || size < 0 || size > 4 * 1024 ** 3)
    throw Error('invalid_asset_size');
  return { hash: hash.parse(key), size };
}

function directory(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (!lstatSync(path).isDirectory()) throw Error('invalid_cache_directory');
}

/** A dedicated database per owner scope. No caller-provided paths inside the cache. */
export function nodeAssetCache(root: string, input: ReplicaScope) {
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
    !input.accountId ||
    input.grantId !== undefined
  )
    throw Error('invalid_cache_scope');
  const scope = {
    origin: origin.origin,
    accountId: input.accountId,
    zoneId: uuid.parse(input.zoneId),
  };
  const base = resolve(root);
  directory(base);
  const cache = join(base, 'tupa-downloads-v1');
  directory(cache);
  const path = join(cache, digest(JSON.stringify(scope)) + '.sqlite');
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('invalid_cache_file');
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA auto_vacuum=FULL;
    PRAGMA foreign_keys=ON;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS downloads (
      hash TEXT PRIMARY KEY, generation TEXT UNIQUE NOT NULL, size INTEGER NOT NULL,
      received INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0, touched INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS blocks (
      generation TEXT REFERENCES downloads(generation) ON DELETE CASCADE, position INTEGER, bytes BLOB NOT NULL,
      PRIMARY KEY(generation,position)
    );
    CREATE INDEX IF NOT EXISTS downloads_age ON downloads(ready,touched,hash);`);

  function atomic<T>(work: () => T) {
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
  function entry(asset: AssetInfo) {
    const row = db.prepare('SELECT * FROM downloads WHERE hash=?').get(asset.hash);
    if (!row) return undefined;
    if (row.size !== asset.size) throw Error('cache_size_mismatch');
    return {
      generation: String(row.generation),
      received: Number(row.received),
      ready: !!row.ready,
    };
  }
  function block(generation: string, position: number, size: number) {
    const bytes = db
      .prepare('SELECT bytes FROM blocks WHERE generation=? AND position=?')
      .get(generation, position)?.bytes;
    if (!(bytes instanceof Uint8Array) || bytes.length !== Math.min(blockSize, size - position))
      throw Error('cache_corrupt');
    return bytes;
  }

  // Verify everything before releasing even one byte. Retain only per-block digests
  // for the second pass, where asynchronous consumers can yield between blocks.
  function verify(asset: AssetInfo, generation: string) {
    const full = createHash('sha256');
    const parts: string[] = [];
    for (let position = 0; position < asset.size; position += blockSize) {
      const bytes = block(generation, position, asset.size);
      full.update(bytes);
      parts.push(digest(bytes));
    }
    if (full.digest('hex') !== asset.hash) throw Error('cache_corrupt');
    return parts;
  }
  async function stream(
    input: AssetInfo,
    write: (chunk: Uint8Array, offset: number) => Promise<void>,
  ) {
    const asset = assetInfo(input);
    const item = entry(asset);
    if (!item?.ready || item.received !== asset.size) throw Error('cache_miss');
    const parts = verify(asset, item.generation);
    db.prepare('UPDATE downloads SET touched=? WHERE generation=?').run(
      Date.now(),
      item.generation,
    );
    for (let position = 0; position < asset.size; position += blockSize) {
      const bytes = block(item.generation, position, asset.size);
      if (digest(bytes) !== parts[position / blockSize]) throw Error('cache_corrupt');
      await write(bytes, position);
    }
  }

  return {
    close: () => db.close(),
    status(input: AssetInfo) {
      const item = entry(assetInfo(input));
      return { ready: item?.ready ?? false, received: item?.received ?? 0 };
    },
    stream,
    async read(input: AssetInfo, maxBytes: number) {
      const asset = assetInfo(input);
      if (
        !Number.isSafeInteger(maxBytes) ||
        maxBytes < 0 ||
        asset.size > Math.min(maxBytes, 32 * blockSize)
      )
        throw Error('cache_read_too_large');
      const result = new Uint8Array(asset.size);
      await stream(asset, async (bytes, position) => result.set(bytes, position));
      return result.buffer;
    },
    async fetch(
      client: TupaClient,
      input: AssetInfo,
      options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
    ) {
      const asset = assetInfo(input);
      const { signal, fetch: transport = fetch } = options;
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
      const endpoint = {
        origin: scope.origin,
        zoneId: scope.zoneId,
        token,
        ...(signal && { signal }),
        fetch: (url: RequestInfo | URL, init?: RequestInit) => {
          guard();
          return transport(url, init);
        },
      };
      db.prepare(
        'INSERT OR IGNORE INTO downloads(hash,generation,size,touched) VALUES(?,?,?,?)',
      ).run(asset.hash, randomUUID(), asset.size, Date.now());
      const item = entry(asset)!;
      const { generation } = item;
      let position = item.received;
      if (
        !Number.isSafeInteger(position) ||
        position < 0 ||
        position > asset.size ||
        (position !== asset.size && position % blockSize !== 0)
      )
        throw Error('cache_corrupt');
      if (!item.ready && (position < asset.size || !asset.size)) {
        // An adapter without ranges returns the whole object. Skip its already
        // persisted prefix, verifying the combined result before publication.
        const offset = position && (await assetCapabilities(endpoint)).range ? position : 0;
        const buffer = new Uint8Array(blockSize);
        let buffered = 0;
        await downloadAsset(
          endpoint,
          asset,
          async (chunk, start) => {
            guard();
            let index = Math.max(0, position - start);
            while (index < chunk.length) {
              const length = Math.min(chunk.length - index, blockSize - buffered);
              buffer.set(chunk.subarray(index, index + length), buffered);
              buffered += length;
              index += length;
              if (buffered === blockSize || position + buffered === asset.size) {
                // The generation fences stale writers after explicit removal. The
                // offset also prevents two downloaders from advancing the same row.
                atomic(() => {
                  if (
                    !db
                      .prepare(
                        'UPDATE downloads SET received=?,touched=? WHERE generation=? AND received=? AND ready=0',
                      )
                      .run(position + buffered, Date.now(), generation, position).changes
                  )
                    throw Error('cache_changed');
                  db.prepare('INSERT INTO blocks(generation,position,bytes) VALUES(?,?,?)').run(
                    generation,
                    position,
                    buffer.subarray(0, buffered),
                  );
                });
                position += buffered;
                buffered = 0;
              }
            }
          },
          offset,
        );
      }
      guard();
      verify(asset, generation);
      if (
        !db
          .prepare('UPDATE downloads SET ready=1,touched=? WHERE generation=? AND received=?')
          .run(Date.now(), generation, asset.size).changes
      )
        throw Error('cache_changed');
      return asset;
    },
    /** Explicit removal includes corrupt and incomplete downloads. */
    remove(input: AssetInfo) {
      const asset = assetInfo(input);
      return !!db
        .prepare('DELETE FROM downloads WHERE hash=? AND size=?')
        .run(asset.hash, asset.size).changes;
    },
    /** Only completed downloads are eligible. The target counts their logical bytes. */
    trim({ keepBytes, maxEntries }: { keepBytes: number; maxEntries: number }) {
      if (
        !Number.isSafeInteger(keepBytes) ||
        keepBytes < 0 ||
        !Number.isSafeInteger(maxEntries) ||
        maxEntries < 1 ||
        maxEntries > 100
      )
        throw Error('invalid_cache_budget');
      return atomic(() => {
        let remaining = Number(
          db.prepare('SELECT coalesce(sum(size),0) AS total FROM downloads WHERE ready=1').get()!
            .total,
        );
        let removed = 0;
        for (const row of db
          .prepare(
            'SELECT generation,size FROM downloads WHERE ready=1 ORDER BY touched,hash LIMIT ?',
          )
          .all(maxEntries)) {
          if (remaining <= keepBytes) break;
          db.prepare('DELETE FROM downloads WHERE generation=?').run(String(row.generation));
          remaining -= Number(row.size);
          removed++;
        }
        return { removed, remaining, more: remaining > keepBytes };
      });
    },
  };
}
