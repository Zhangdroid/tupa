/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, it, expect } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { TupaClient, type Feed } from './index';
import { BackgroundSync } from './background-sync';
import { OfflineReplica, sqliteDriver } from './offline';
import { ReminderDispatch } from './reminder-dispatch';
import { replicaAccess, restoreReplicaAccess, revokeReplica } from './revocation';
import { uuid7 } from './uuid';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});

async function setup() {
  const context = await fixture();
  const { client, platform } = context;
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const root = mkdtempSync(join(tmpdir(), 'revocation-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  function open() {
    const database = new DatabaseSync(join(root, 'local.sqlite'));
    cleanup.push(() => database.close());
    return sqliteDriver(database);
  }
  const db = open();
  return { ...context, scope, open, db, replica: new OfflineReplica(db, scope, client) };
}

it('durably gates one scope and preserves pending attachments and local operations after a cleanup failure', async () => {
  const { scope, replica, client, db, open, platform, transport } = await setup();
  const bytes = new TextEncoder().encode('private content').buffer;
  const doc = await replica.createWithAsset('tupa.file', { title: 'sample' }, bytes);
  const reminder = replica.create('tupa.reminder', {
    title: 'sample',
    due: '2030-01-01T12:00:00Z',
  });
  const pending = replica.pending();
  const dispatch = new ReminderDispatch(db, scope, 'phone');
  dispatch.refresh(replica, [{ recordId: reminder.id, devices: ['phone'] }]);
  const jobs = new BackgroundSync(db, scope);
  jobs.register(scope);
  const others = [
    { accountId: uuid7() },
    { grantId: uuid7() },
    { zoneId: uuid7() },
    { origin: 'https://elsewhere.test' },
  ].map((change) => {
    const other = { ...scope, ...change };
    const local = new OfflineReplica(db, other, {
      pull: async () => {
        throw Error();
      },
      push: async () => {
        throw Error();
      },
    });
    local.create('tupa.task', { title: 'unaffected' });
    new BackgroundSync(db, other).register(other);
    return { other, local };
  });
  const sibling = new OfflineReplica(open(), scope, client);
  const first = revokeReplica(db, { ...scope, origin: scope.origin + '/' }, async (value) => {
    expect(value).toEqual(scope);
    throw Error('private failure detail');
  });
  expect(() => sibling.list()).toThrow('replica_locked');
  await expect(first).rejects.toThrow(/^cleanup_incomplete$/);
  const fresh = open();
  expect(replicaAccess(fresh, scope)).toBe('cleanup');
  expect(OfflineReplica.localZones(fresh, scope).some((row) => row.zoneId === scope.zoneId)).toBe(
    false,
  );
  expect(() => new OfflineReplica(fresh, scope, client)).toThrow('replica_locked');
  expect(() => replica.pendingAsset(doc.payload.assetId as string)).toThrow('replica_locked');
  expect(() => replica.update(doc.id, { title: 'changed' })).toThrow('replica_locked');
  expect(() => jobs.register(scope)).toThrow('replica_locked');
  expect(dispatch.pending()).toMatchObject([{ action: 'cancel' }]);
  expect(() => dispatch.authorize()).toThrow('replica_locked');
  await expect(restoreReplicaAccess(fresh, scope, client, { confirm: true })).rejects.toThrow(
    'restore_unavailable',
  );
  for (const { other, local } of others) {
    expect(local.list()).toHaveLength(1);
    expect(new BackgroundSync(db, other).list()).toEqual([other]);
  }
  await revokeReplica(fresh, scope, async () => {});
  expect(replicaAccess(fresh, scope)).toBe('locked');
  const foreign = new TupaClient(platform.origin, undefined, transport);
  await foreign.register('another@example.test', 'another owner test password');
  await expect(restoreReplicaAccess(fresh, scope, foreign, { confirm: true })).rejects.toThrow(
    'account_mismatch',
  );
  expect(replicaAccess(fresh, scope)).toBe('locked');
  await restoreReplicaAccess(fresh, scope, client, { confirm: true });
  expect(replicaAccess(fresh, scope)).toBe('active');
  expect(() => sibling.pending()).toThrow('replica_locked');
  expect(() => replica.get(doc.id)).toThrow('replica_locked');
  await expect(replica.sync()).rejects.toThrow('replica_locked');
  const restored = new OfflineReplica(fresh, scope, client);
  expect(restored.pending()).toEqual(pending);
  expect(restored.pendingAsset(doc.payload.assetId as string)).toEqual(bytes);
  expect(jobs.list().some((row) => row.zoneId === scope.zoneId)).toBe(false);
  expect((await client.pull()).items).toHaveLength(0);
});

it('discards a late sync response and prevents a stale online check from undoing a second revocation', async () => {
  const { scope, client, db, platform, transport } = await setup();
  const page = Promise.withResolvers<Feed>();
  const local = new OfflineReplica(db, scope, {
    pull: () => page.promise,
    push: async () => {
      throw Error('unexpected_push');
    },
  });
  const sync = local.sync();
  await client.create('tupa.task', { title: 'remote' });
  await revokeReplica(db, scope, async () => {});
  const wait = Promise.withResolvers<void>();
  const delayed = new TupaClient(platform.origin, client.credentials, async (url, init) => {
    const result = await transport(url, init);
    await wait.promise;
    return result;
  });
  const attempt = restoreReplicaAccess(db, scope, delayed, { confirm: true });
  await revokeReplica(db, scope, async () => {});
  wait.resolve();
  await expect(attempt).rejects.toThrow('restore_unavailable');
  await restoreReplicaAccess(db, scope, client, { confirm: true });
  page.resolve(await client.pull());
  await expect(sync).rejects.toThrow('replica_locked');
  const next = new OfflineReplica(db, scope, client);
  expect(next.status().cursor).toBe(0);
  await next.sync();
  expect(next.list()).toHaveLength(1);
});

it('keeps a committed but unacknowledged batch until a fresh handle reconciles it once', async () => {
  const { scope, client, open, db } = await setup();
  const committed = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const old = new OfflineReplica(db, scope, {
    pull: (cursor, limit) => client.pull(cursor, limit),
    push: async (ops) => {
      const receipt = await client.push(ops);
      committed.resolve();
      await release.promise;
      return receipt;
    },
  });
  const task = old.create('tupa.task', { title: 'Pack' });
  const before = old.pending();
  const run = old.syncBatches();
  await committed.promise;
  const other = open();
  await revokeReplica(other, scope, async () => {});
  await restoreReplicaAccess(other, scope, client, { confirm: true });
  release.resolve();
  await expect(run).rejects.toThrow('replica_locked');
  expect(() => old.pending()).toThrow('replica_locked');
  const fresh = new OfflineReplica(other, scope, client);
  expect(fresh.pending()).toEqual(before);
  expect((await fresh.syncBatches()).more).toBe(false);
  expect(fresh.get(task.id)).toEqual(await client.get(task.id));
  expect(fresh.pending()).toEqual([]);
  expect((await client.pull()).items).toHaveLength(1);
});
