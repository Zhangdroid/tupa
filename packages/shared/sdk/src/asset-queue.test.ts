/// <reference types="node" />
import { serve } from '@hono/node-server';
import { once } from 'node:events';
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { assetPartSize, assetQueueProvider } from './asset-queue';
import { nodeAssetFiles } from './runtime/node-asset-files';
import { BackgroundSync } from './background-sync';
import { TupaClient } from './index';
import { OfflineReplica, sqliteDriver } from './offline';

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});
function files() {
  const root = mkdtempSync(join(tmpdir(), 'asset-queue-'));
  cleanup.push(() => rmSync(root, { force: true, recursive: true }));
  const open = () => {
    const db = new DatabaseSync(join(root, 'queue.sqlite'));
    cleanup.push(() => {
      if (db.isOpen) db.close();
    });
    return db;
  };
  const ref = 'private-file.bin';
  const path = join(root, ref);
  writeFileSync(path, 'test');
  return { root, ref, path, open, ...nodeAssetFiles(root) };
}
async function setup() {
  const { platform, client, transport } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const local = files();
  const scope = { origin: platform.origin, accountId, zoneId };
  const db = sqliteDriver(local.open());
  const read = vi.fn(local.read);
  const request = vi.fn(transport);
  const provider = assetQueueProvider(client, scope, read, { fetch: request });
  const replica = new OfflineReplica(db, scope, provider);
  const file = await local.prepare(local.ref);
  const record = replica.createWithLargeAsset('tupa.file', { title: 'Title' }, file);
  return { client, scope, db, read, request, replica, file, record, provider, local, transport };
}

it('resumes a >32 MiB file from disk after a dropped part and replays the same lost record operation', async () => {
  const { app, client: owner, platform } = await fixture();
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  cleanup.push(async () => {
    const closed = once(server, 'close');
    server.close();
    if ('closeAllConnections' in server) server.closeAllConnections();
    await closed;
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('missing_listener');
  const origin = 'http://127.0.0.1:' + address.port;
  const sent: string[] = [];
  const client = new TupaClient(origin, owner.credentials, async (url, init) => {
    const result = await fetch(url, init);
    if (init?.method === 'POST' && url instanceof URL && url.pathname === '/v1/sync') {
      if (typeof init.body !== 'string') throw Error('invalid_sync_body');
      sent.push(init.body);
      if (sent.length === 1) {
        await result.text();
        throw Error('lost_record_receipt');
      }
    }
    return result;
  });
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin, accountId, zoneId };
  const local = files();
  const block = new Uint8Array(assetPartSize).fill(79);
  for (let i = 0; i < 8; i++) appendFileSync(local.path, block);
  const file = await local.prepare(local.ref);
  expect(file.parts).toHaveLength(9);
  const read = vi.fn(local.read);
  let lost = false;
  const transport: typeof fetch = async (url, init) => {
    const result = await fetch(url, init);
    if (!lost && init?.method === 'PUT') {
      lost = true;
      await result.text();
      throw Error('lost_part_receipt');
    }
    return result;
  };
  const reopen = (db: DatabaseSync) =>
    new OfflineReplica(
      sqliteDriver(db),
      scope,
      assetQueueProvider(client, scope, read, { fetch: transport }),
    );
  const first = local.open();
  const replica = reopen(first);
  const record = replica.createWithLargeAsset('tupa.video', { title: 'Movie' }, file);
  const queued = replica.pendingLargeAssets();
  expect(replica.get(record.id)?.payload.assetId).toBe(file.hash);
  expect(replica.pendingAsset(file.hash)).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  await expect(replica.sync()).rejects.toThrow('lost_part_receipt');
  expect(sent).toEqual([]);
  first.close();
  const db = local.open();
  const resumed = reopen(db);
  expect(resumed.pendingLargeAssets()).toEqual(queued);
  await expect(resumed.sync()).rejects.toThrow('lost_record_receipt');
  expect(read.mock.calls.map(([, start]) => start)).toEqual(
    Array.from({ length: 9 }, (_, i) => i * assetPartSize),
  );
  expect(resumed.pendingLargeAssets()).toEqual(queued);
  db.close();
  rmSync(local.path);
  const last = reopen(local.open());
  await last.sync();
  expect(last.pendingLargeAssets()).toEqual([]);
  expect(last.status().pending).toBe(0);
  expect(sent).toHaveLength(2);
  // The lost receipt advances the feed before replay. Only its checkpoint may change.
  const { checkpoint, ...replayed } = JSON.parse(sent[1]!);
  expect(checkpoint).toMatch(/^[1-9][0-9]*[.][0-9a-f]{32}$/);
  expect(JSON.stringify(replayed)).toBe(sent[0]);
  expect(sent[0]).not.toContain(local.ref);
  expect(read).toHaveBeenCalledTimes(9);
  expect((await client.zoneRecords(zoneId)).items.map((item) => item.id)).toEqual([record.id]);
  expect(await platform.db.all('SELECT hash,size FROM blobs')).toEqual([
    { hash: file.hash, size: file.size },
  ]);
  const database = readFileSync(join(local.root, 'queue.sqlite'));
  expect(database.length).toBeLessThan(assetPartSize);
  expect(database.includes(client.credentials.accessToken)).toBe(false);
}, 30000);

it('preserves a missing file, pauses it across restart and verifies a replacement before transmission', async () => {
  const { local, replica, file, record, client, scope, request, provider } = await setup();
  const [job] = replica.pendingLargeAssets();
  renameSync(local.path, join(local.root, 'restored'));
  await expect(replica.sync()).rejects.toThrow('asset_unavailable');
  expect(replica.get(record.id)?.payload.assetId).toBe(file.hash);
  replica.pauseRecord(record.id, [job!.op]);
  const next = new OfflineReplica(sqliteDriver(local.open()), scope, provider);
  expect(next.pendingLargeAssets()).toEqual([{ ...job, paused: true }]);
  next.create('tupa.note', { title: 'Independent', content: 'Text' });
  await next.sync();
  expect((await client.zoneRecords(scope.zoneId)).items).toHaveLength(1);
  expect(next.status().pending).toBe(1);
  writeFileSync(local.path, 'fake');
  next.resumeRecord(record.id);
  await expect(next.sync()).rejects.toThrow('asset_changed');
  expect(request.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  next.relinkLargeAsset(job!.op, local.ref, 'restored');
  expect(() => next.relinkLargeAsset(job!.op, local.ref, 'wrong')).toThrow('review_changed');
  await next.sync();
  expect(next.pendingLargeAssets()).toEqual([]);
  expect((await client.get(record.id)).payload.assetId).toBe(file.hash);
});

it('isolates references across accounts, hosts and zones and blocks wrong sessions before file access', async () => {
  const { db, provider, scope, client, read, request, local, replica, file } = await setup();
  const other = { ...scope, accountId: 'other' };
  const zone = { ...scope, zoneId: (await client.createZone('Other')).id };
  for (const mismatch of [other, zone, { ...scope, origin: 'https://alternate.example.test' }]) {
    expect(() => new OfflineReplica(db, mismatch, provider)).toThrow('scope_mismatch');
    expect(
      new OfflineReplica(db, mismatch, {
        pull: client.pull.bind(client),
        push: client.push.bind(client),
      }).pendingLargeAssets(),
    ).toEqual([]);
  }
  expect(() => assetQueueProvider(client, { ...scope, grantId: 'guest' }, local.read)).toThrow(
    'owner_required',
  );
  await expect(
    provider.uploadLarge!(file, () => {
      throw Error('paused');
    }),
  ).rejects.toThrow('paused');
  const wrong = assetQueueProvider(client, other, read, { fetch: request });
  await expect(wrong.uploadLarge!(file, () => {})).rejects.toThrow('account_mismatch');
  client.credentials = { ...client.credentials };
  await expect(replica.sync()).rejects.toThrow('session_changed');
  expect(read).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  expect(replica.status().pending).toBe(1);
});

it('aborts a late reader on sign-out without uploading the slice and retries in a background task', async () => {
  const { client, scope, db, local, request, replica, transport } = await setup();
  const changed = new OfflineReplica(
    db,
    scope,
    assetQueueProvider(
      client,
      scope,
      async (...args) => {
        const bytes = await local.read(...args);
        client.credentials = { ...client.credentials };
        return bytes;
      },
      { fetch: request },
    ),
  );
  await expect(changed.sync()).rejects.toThrow('session_changed');
  expect(request.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  const worker = new BackgroundSync(db, scope);
  worker.register(scope);
  const report = await worker.run((zone, signal) =>
    assetQueueProvider(client, zone, local.read, { signal, fetch: transport }),
  );
  expect(report.results).toEqual([{ zoneId: scope.zoneId, state: 'synced', pending: 0 }]);
  expect(replica.pendingLargeAssets()).toEqual([]);
});

it('validates opaque references and manifests and rolls back queue writes atomically', async () => {
  const { replica, file, local, db, scope, client } = await setup();
  symlinkSync(local.path, join(local.root, 'link'));
  await expect(local.prepare('link')).rejects.toThrow();
  await expect(local.prepare('../secret')).rejects.toThrow();
  for (const bad of [
    { ...file, parts: [] },
    { ...file, size: -1 },
    { ...file, ref: 'https://example.test' },
  ])
    expect(() => replica.createWithLargeAsset('tupa.photo', {}, bad)).toThrow();
  expect(() =>
    replica.createWithLargeAsset('tupa.photo', { assetId: '0'.repeat(64) }, file),
  ).toThrow('hash_mismatch');
  db.exec(
    "CREATE TRIGGER refuse BEFORE INSERT ON tupa_pending_large_files_v1 BEGIN SELECT RAISE(ABORT, 'disk_failure'); END;",
  );
  expect(() => replica.createWithLargeAsset('tupa.photo', {}, file)).toThrow('disk_failure');
  expect(replica.list()).toHaveLength(1);
  expect(replica.status().pending).toBe(1);
  const plain = new OfflineReplica(db, scope, client);
  await expect(plain.sync()).rejects.toThrow('asset_upload_unsupported');
  expect(plain.pendingLargeAssets()).toHaveLength(1);
});

it('cancels a background transfer in the reader and preserves the same operation for retry', async () => {
  const { local, scope, client, replica, db, request } = await setup();
  const worker = new BackgroundSync(db, scope);
  worker.register(scope);
  const controller = new AbortController();
  const pending = replica.pendingLargeAssets();
  const report = await worker.run(
    (zone, signal) =>
      assetQueueProvider(
        client,
        zone,
        async (...args) => {
          const bytes = await local.read(...args);
          controller.abort();
          return bytes;
        },
        { signal, fetch: request },
      ),
    { signal: controller.signal },
  );
  expect(report.state).toBe('cancelled');
  expect(request.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  expect(replica.pendingLargeAssets()).toEqual(pending);
  await replica.sync();
  expect(replica.pendingLargeAssets()).toEqual([]);
});

it('observes a concurrent pause before sending bytes read by another worker', async () => {
  const { local, scope, client, replica, db, request, record } = await setup();
  const pending = replica.pendingLargeAssets();
  const worker = new OfflineReplica(
    db,
    scope,
    assetQueueProvider(
      client,
      scope,
      async (...args) => {
        const bytes = await local.read(...args);
        replica.pauseRecord(record.id, [pending[0]!.op]);
        return bytes;
      },
      { fetch: request },
    ),
  );
  await expect(worker.sync()).rejects.toThrow('asset_queue_changed');
  expect(request.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  expect(worker.pendingLargeAssets()[0]?.paused).toBe(true);
  replica.resumeRecord(record.id);
  await replica.sync();
  expect(replica.pendingLargeAssets()).toEqual([]);
});
