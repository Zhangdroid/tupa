/// <reference types="node" />
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { revokeReplica, restoreReplicaAccess } from './revocation';
import { sqliteAssetCache, type AssetCache } from './asset-cache';
import { nodeAssetCache } from './runtime/node-asset-cache';
import { OfflineReplica, sqliteDriver } from './offline';

const releases: Array<() => void> = [];
afterEach(() => {
  while (releases.length) releases.pop()!();
});
const block = 1024 * 1024;
function info(bytes: Uint8Array) {
  return { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.byteLength };
}
async function setup() {
  const { client, platform, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const root = mkdtempSync(join(tmpdir(), 'tupa-cache-test-'));
  releases.push(() => rmSync(root, { force: true, recursive: true }));
  function open(other = scope) {
    const cache = nodeAssetCache(root, other);
    releases.push(() => cache.close());
    return cache;
  }
  function mutate() {
    const path = join(root, 'tupa-downloads-v1');
    const db = new DatabaseSync(
      join(
        path,
        readdirSync(path).find((name) => name.endsWith('.sqlite'))!,
      ),
    );
    try {
      db.exec(
        'UPDATE blocks SET bytes=zeroblob(length(bytes)) WHERE position=(SELECT max(position) FROM blocks)',
      );
    } finally {
      db.close();
    }
  }
  return { scope, open, root, mutate, client, transport };
}

it('resumes at the durable offset and verifies complete bytes again offline across reopen', async () => {
  const { root, scope, open, client, transport } = await setup();
  const bytes = new Uint8Array(block * 2 + 25).fill(67);
  const asset = info(bytes);
  await client.upload(asset.hash, bytes.buffer);
  const first = nodeAssetCache(root, scope);
  const interrupted: typeof fetch = async () => {
    let part = 0;
    return new Response(
      new ReadableStream({
        pull(controller) {
          if (!part++) controller.enqueue(bytes.slice(0, block + 20));
          else controller.error(Error('disconnected'));
        },
      }),
      { headers: { 'Content-Length': String(bytes.length) } },
    );
  };
  await expect(first.fetch(client, asset, { fetch: interrupted })).rejects.toThrow('disconnected');
  expect(first.status(asset)).toEqual({ ready: false, received: block });
  expect(first.usage()).toMatchObject({ partialBytes: block, readyBytes: 0, reclaimableBytes: 0 });
  expect(() => first.pin(asset, true)).toThrow('cache_miss');
  expect(first.trim({ keepBytes: 0, maxEntries: 1 })).toEqual({
    removed: 0,
    remaining: 0,
    more: false,
  });
  await expect(first.read(asset, bytes.length)).rejects.toThrow('cache_miss');
  first.close();
  const cache = open();
  const request = vi.fn(transport);
  await cache.fetch(client, asset, { fetch: request });
  expect(
    request.mock.calls.some(
      ([, init]) => new Headers(init?.headers).get('range') === 'bytes=' + block + '-',
    ),
  ).toBe(true);
  const offline = open();
  expect(offline.status(asset)).toEqual({ ready: true, received: bytes.length });
  await expect(offline.read(asset, 20)).rejects.toThrow('cache_read_too_large');
  expect(
    new Uint8Array(await offline.read(asset, bytes.length)).every((value) => value === 67),
  ).toBe(true);
  const checksum = createHash('sha256');
  let size = 0;
  await offline.stream(asset, async (chunk, offset) => {
    expect(offset).toBe(size);
    expect(chunk.byteLength).toBeLessThanOrEqual(block);
    checksum.update(chunk);
    size += chunk.byteLength;
  });
  expect(checksum.digest('hex')).toBe(asset.hash);
});

it('rejects corrupt delivery and validates the complete cached image before exposing its first block', async () => {
  const { open, client, transport, mutate } = await setup();
  const bytes = new Uint8Array(block + 1).fill(74);
  const asset = info(bytes);
  await client.upload(asset.hash, bytes.buffer);
  const cache = open();
  await expect(
    cache.fetch(client, asset, {
      fetch: async () =>
        new Response(new Uint8Array(bytes.length), {
          headers: { 'content-length': String(bytes.length) },
        }),
    }),
  ).rejects.toThrow('cache_corrupt');
  expect(cache.status(asset).ready).toBe(false);
  expect(cache.remove(asset)).toBe(true);
  await cache.fetch(client, asset, { fetch: transport });
  const write = vi.fn(async () => {});
  mutate();
  await expect(cache.stream(asset, write)).rejects.toThrow('cache_corrupt');
  expect(write).not.toHaveBeenCalled();
  expect(cache.remove(asset)).toBe(true);
  await cache.fetch(client, asset, { fetch: transport });
  await expect(
    cache.stream(asset, async (_, offset) => {
      if (offset === 0) mutate();
    }),
  ).rejects.toThrow('cache_corrupt');
});

it('keeps owner, host and zone isolated and blocks stale sessions before download publication', async () => {
  const { open, root, scope, client, transport } = await setup();
  const bytes = new Uint8Array([1, 9]);
  const asset = info(bytes);
  await client.upload(asset.hash, bytes.buffer);
  const cache = open();
  await cache.fetch(client, asset, { fetch: transport });
  expect(() => nodeAssetCache(root, { ...scope, grantId: 'guest' })).toThrow('invalid_cache_scope');
  for (const other of [
    { ...scope, origin: 'https://other.example' },
    { ...scope, accountId: 'other' },
    { ...scope, zoneId: (await client.createZone('Other')).id },
  ]) {
    const isolated = open(other);
    await expect(isolated.read(asset, 100)).rejects.toThrow('cache_miss');
    expect(isolated.remove(asset)).toBe(false);
  }
  const request = vi.fn(transport);
  await expect(
    open({ ...scope, accountId: 'wrong' }).fetch(client, asset, { fetch: request }),
  ).rejects.toThrow('account_mismatch');
  expect(request).not.toHaveBeenCalled();
  expect(cache.remove(asset)).toBe(true);
  await expect(
    cache.fetch(client, asset, {
      fetch: async (url, init) => {
        const response = await transport(url, init);
        client.credentials = { ...client.credentials };
        return response;
      },
    }),
  ).rejects.toThrow('session_changed');
  expect(cache.status(asset).ready).toBe(false);
});

it('bounds explicit cleanup independently of an unsynced upload with the same digest', async () => {
  const { open, scope, client, transport } = await setup();
  const cache = open();
  const db = new DatabaseSync(':memory:');
  releases.push(() => db.close());
  const replica = new OfflineReplica(sqliteDriver(db), scope, client);
  for (const value of [1, 2, 3]) {
    const bytes = new Uint8Array([value]);
    const asset = info(bytes);
    await client.upload(asset.hash, bytes.buffer);
    await cache.fetch(client, asset, { fetch: transport });
    await replica.createWithAsset('tupa.file', { title: 'draft' }, bytes.buffer);
  }
  expect(() => cache.trim({ keepBytes: -1, maxEntries: 1 })).toThrow('invalid_cache_budget');
  expect(cache.trim({ keepBytes: 0, maxEntries: 1 })).toEqual({
    removed: 1,
    remaining: 2,
    more: true,
  });
  expect(cache.trim({ keepBytes: 0, maxEntries: 3 })).toEqual({
    removed: 2,
    remaining: 0,
    more: false,
  });
  expect(replica.status().pending).toBe(3);
  for (const value of [1, 2, 3]) {
    const asset = info(new Uint8Array([value]));
    expect(replica.pendingAsset(asset.hash)).toEqual(new Uint8Array([value]).buffer);
  }
});

it('prevents a late writer from resurrecting an explicitly removed partial download', async () => {
  const { open, client, transport } = await setup();
  const cache = open();
  const other = open();
  const body = new Uint8Array([3, 5]);
  const asset = info(body);
  await client.upload(asset.hash, body.buffer);
  await expect(
    cache.fetch(client, asset, {
      fetch: async (url, init) => {
        expect(other.remove(asset)).toBe(true);
        return transport(url, init);
      },
    }),
  ).rejects.toThrow('cache_changed');
  expect(cache.status(asset)).toEqual({ ready: false, received: 0 });
  await cache.fetch(client, asset, { fetch: transport });
  expect(await cache.read(asset, 10)).toEqual(body.buffer);
});

it('resumes a large download without ranges and bounds application buffers', async () => {
  const { open, client } = await setup();
  const chunk = new Uint8Array(block).fill(6);
  const checksum = createHash('sha256');
  for (let i = 0; i < 33; i++) checksum.update(chunk);
  const asset = { hash: checksum.digest('hex'), size: block * 33 };
  const cache = open();
  const controller = new AbortController();
  const response = (abort: boolean) => {
    let count = 0;
    return new Response(
      new ReadableStream({
        pull(stream) {
          if (abort && count === 3) controller.abort();
          if (count++ < 33) stream.enqueue(chunk);
          else stream.close();
        },
      }),
      { headers: { 'content-length': String(asset.size) } },
    );
  };
  await expect(
    cache.fetch(client, asset, { fetch: async () => response(true), signal: controller.signal }),
  ).rejects.toThrow();
  expect(cache.status(asset).received).toBeGreaterThan(0);
  await cache.fetch(client, asset, {
    fetch: async (url, init) => {
      if (url instanceof URL && url.pathname.endsWith('/capabilities'))
        return Response.json({
          range: false,
          streaming: true,
          directMaxBytes: 32 * block,
          multipartMaxBytes: asset.size,
          partSize: 4 * block,
        });
      expect(new Headers(init?.headers).has('range')).toBe(false);
      return response(false);
    },
  });
  await expect(cache.read(asset, asset.size)).rejects.toThrow('cache_read_too_large');
  const received = createHash('sha256');
  await cache.stream(asset, async (bytes) => {
    expect(bytes.byteLength).toBe(block);
    received.update(bytes);
  });
  expect(received.digest('hex')).toBe(asset.hash);
});

for (const backend of ['node', 'sqlite']) {
  it(`protects offline pins while bounding eviction and inventory after reopening ${backend}`, async () => {
    const { open, scope, client, transport, root } = await setup();
    const db = new DatabaseSync(join(root, 'shared.sqlite'));
    releases.push(() => db.close());
    const driver = sqliteDriver(db);
    const replica = new OfflineReplica(driver, scope, client);
    const create = (): AssetCache =>
      backend === 'node' ? open() : sqliteAssetCache(driver, scope);
    const cache = create();
    const data = [1, 2, 3].map((i) => new Uint8Array(i).fill(i));
    const pinned = info(data[2]!);
    expect(() => cache.pin(pinned, true)).toThrow('cache_miss');
    for (const bytes of data) {
      const asset = info(bytes);
      await client.upload(asset.hash, bytes.buffer);
      await cache.fetch(client, asset, { fetch: transport });
      await replica.createWithAsset('tupa.file', { title: 'unsynced' }, bytes.buffer);
    }
    cache.pin(pinned, true);
    const again = create();
    expect(again.usage()).toEqual({
      entries: 3,
      readyBytes: 6,
      pinnedBytes: 3,
      reclaimableBytes: 3,
      partialBytes: 0,
    });
    const page = again.entries(2);
    expect(page).toHaveLength(2);
    const list = page.concat(again.entries(2, page.at(-1)!.hash));
    expect(list.map((row) => row.hash)).toEqual(data.map((bytes) => info(bytes).hash).sort());
    expect(list.filter((row) => row.pinned)).toMatchObject([pinned]);
    expect(() => again.entries(101)).toThrow('invalid_cache_budget');
    expect(again.remove(pinned)).toBe(false);
    expect(again.trim({ keepBytes: 0, maxEntries: 1 })).toMatchObject({ removed: 1, more: true });
    expect(again.trim({ keepBytes: 0, maxEntries: 1 })).toEqual({
      removed: 1,
      remaining: 3,
      more: false,
    });
    expect(await again.read(pinned, 3)).toEqual(data[2]!.buffer);
    again.pin(pinned, false);
    expect(again.remove(pinned)).toBe(true);
    expect(again.usage().entries).toBe(0);
    expect(replica.status().pending).toBe(3);
    for (const bytes of data) expect(replica.pendingAsset(info(bytes).hash)).toEqual(bytes.buffer);
  });
}

it('separates portable cache profiles and checks session and size before publication', async () => {
  const { scope, client, transport } = await setup();
  const db = new DatabaseSync(':memory:');
  releases.push(() => db.close());
  const driver = sqliteDriver(db);
  const cache = sqliteAssetCache(driver, scope);
  const body = new Uint8Array([11, 12]);
  const asset = info(body);
  await client.upload(asset.hash, body.buffer);
  const request = vi.fn(transport);
  await expect(
    cache.fetch(client, { ...asset, size: 32 * block + 1 }, { fetch: request }),
  ).rejects.toThrow('invalid_asset_size');
  expect(() => sqliteAssetCache(driver, { ...scope, grantId: 'guest' })).toThrow(
    'invalid_cache_scope',
  );
  await expect(
    sqliteAssetCache(driver, { ...scope, accountId: 'other' }).fetch(client, asset, {
      fetch: request,
    }),
  ).rejects.toThrow('account_mismatch');
  expect(request).not.toHaveBeenCalled();
  await cache.fetch(client, asset, { fetch: transport });
  for (const other of [
    { ...scope, origin: 'https://other.example' },
    { ...scope, accountId: 'other' },
    { ...scope, zoneId: (await client.createZone('Other')).id },
  ]) {
    const isolated = sqliteAssetCache(driver, other);
    expect(isolated.entries(10)).toEqual([]);
    expect(isolated.remove(asset)).toBe(false);
    expect(isolated.trim({ keepBytes: 0, maxEntries: 1 }).removed).toBe(0);
    await expect(isolated.read(asset, 2)).rejects.toThrow('cache_miss');
  }
  expect(await cache.read(asset, 2)).toEqual(body.buffer);
  expect(cache.remove(asset)).toBe(true);
  await expect(
    cache.fetch(client, asset, {
      fetch: async (url, init) => {
        const result = await transport(url, init);
        client.credentials = { ...client.credentials };
        return result;
      },
    }),
  ).rejects.toThrow('session_changed');
  expect(cache.status(asset).ready).toBe(false);
});

it('never publishes a removed or interrupted portable transfer or a corrupt snapshot', async () => {
  const { scope, client, transport, root } = await setup();
  const path = join(root, 'cache.sqlite');
  const db = new DatabaseSync(path);
  const driver = sqliteDriver(db);
  const cache = sqliteAssetCache(driver, scope);
  const bytes = new Uint8Array(block + 2).fill(9);
  const asset = info(bytes);
  await client.upload(asset.hash, bytes.buffer);
  const abort = new AbortController();
  await expect(
    cache.fetch(client, asset, {
      signal: abort.signal,
      fetch: async (url, init) => {
        const response = await transport(url, init);
        abort.abort();
        return response;
      },
    }),
  ).rejects.toThrow();
  expect(cache.status(asset)).toEqual({ ready: false, received: 0 });
  await expect(
    cache.fetch(client, asset, {
      fetch: async (url, init) => {
        expect(sqliteAssetCache(driver, scope).remove(asset)).toBe(true);
        return transport(url, init);
      },
    }),
  ).rejects.toThrow('cache_changed');
  expect(cache.usage().entries).toBe(0);
  await expect(
    cache.fetch(client, asset, {
      fetch: async () =>
        new Response(new Uint8Array(bytes.length), {
          headers: { 'content-length': String(bytes.length) },
        }),
    }),
  ).rejects.toThrow('cache_corrupt');
  expect(cache.status(asset).ready).toBe(false);
  await cache.fetch(client, asset, { fetch: transport });
  db.close();
  const next = new DatabaseSync(path);
  releases.push(() => next.close());
  const offline = sqliteAssetCache(sqliteDriver(next), scope);
  await expect(offline.read(asset, block)).rejects.toThrow('cache_read_too_large');
  const offsets: number[] = [];
  await offline.stream(asset, async (chunk, offset) => {
    expect(chunk.byteLength).toBeLessThanOrEqual(block);
    expect(chunk[0]).toBe(9);
    chunk.fill(0);
    offsets.push(offset);
  });
  expect(offsets).toEqual([0, block]);
  next.exec('UPDATE tupa_cache_v1 SET body=zeroblob(size)');
  const write = vi.fn(async () => {});
  await expect(offline.stream(asset, write)).rejects.toThrow('cache_corrupt');
  expect(write).not.toHaveBeenCalled();
});

it('invalidates pinned downloads and stops streaming at revocation without touching other zones', async () => {
  const { scope, client, transport } = await setup();
  const db = new DatabaseSync(':memory:');
  releases.push(() => db.close());
  const driver = sqliteDriver(db);
  const cache = sqliteAssetCache(driver, scope);
  const body = new Uint8Array(block + 1);
  const asset = info(body);
  await client.upload(asset.hash, body.buffer);
  await cache.fetch(client, asset, { fetch: transport });
  cache.pin(asset, true);
  const calls: number[] = [];
  await expect(
    cache.stream(asset, async (_, offset) => {
      calls.push(offset);
      await revokeReplica(driver, { ...scope, grantId: 'guest' }, async () => {});
      expect(cache.usage().pinnedBytes).toBe(asset.size);
      await revokeReplica(driver, scope, async () => {});
    }),
  ).rejects.toThrow('replica_locked');
  expect(calls).toEqual([0]);
  expect(() => sqliteAssetCache(driver, scope)).toThrow('replica_locked');
  await restoreReplicaAccess(driver, scope, client, { confirm: true });
  expect(() => cache.usage()).toThrow('replica_locked');
  const next = sqliteAssetCache(driver, scope);
  expect(next.usage().entries).toBe(0);
  expect(driver.all('SELECT * FROM tupa_cache_pins_v1')).toEqual([]);
  await expect(next.read(asset, asset.size)).rejects.toThrow('cache_miss');
});
