/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import type { CloudRecord } from '@tupa/schemas';
import { BackgroundSync, defineSyncTask } from './background-sync';
import { OfflineReplica, sqliteDriver, type ReplicaScope } from './offline';
import type { SyncProvider } from './index';

const owner = { origin: 'https://example.test', accountId: 'owner' };
const first = { ...owner, zoneId: '018f0553-d644-7777-bb00-ae3a56c4e3a9' };
const second = { ...owner, zoneId: '018f0553-d644-7777-bb00-ae3a56c4e3aa' };
const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.useRealTimers();
  while (cleanups.length) cleanups.pop()!();
});
function onDisk() {
  const tmp = mkdtempSync(join(tmpdir(), 'tupa-background-'));
  cleanups.push(() => rmSync(tmp, { recursive: true, force: true }));
  return join(tmp, 'data.sqlite');
}
function open(path = ':memory:') {
  const db = new DatabaseSync(path);
  cleanups.push(() => {
    if (db.isOpen) db.close();
  });
  const driver = sqliteDriver(db);
  const jobs = new BackgroundSync(driver, owner);
  return { db, driver, jobs };
}

function provider(scope: ReplicaScope, records: CloudRecord[] = []): SyncProvider {
  return {
    assertScope(s) {
      if (
        s.origin !== scope.origin ||
        s.accountId !== scope.accountId ||
        s.zoneId !== scope.zoneId ||
        s.grantId !== scope.grantId
      )
        throw Error('scope_mismatch');
    },
    async pull(cursor = 0) {
      return {
        zoneId: scope.zoneId,
        cursor: records.length,
        hasMore: false,
        items: records.slice(cursor).map((record, i) => ({ record, seq: cursor + i + 1 })),
      };
    },
    async push() {
      throw Error('no_writes_expected');
    },
  };
}

it('carries the committed checkpoint through bounded background reads and writes', async () => {
  const { driver, jobs } = open();
  const source = provider(first);
  const replica = new OfflineReplica(driver, first, source);
  const draft = replica.create('tupa.task', { title: 'waiting' });
  const checkpoint = 'a'.repeat(32);
  const pull = vi.spyOn(source, 'pull').mockResolvedValueOnce({
    zoneId: first.zoneId,
    cursor: 1,
    hasMore: false,
    checkpoint,
    items: [{ record: draft, seq: 1 }],
  });
  await replica.catchUp(1);
  pull.mockResolvedValue({
    zoneId: first.zoneId,
    cursor: 1,
    hasMore: false,
    checkpoint,
    items: [],
  });
  const push = vi.spyOn(source, 'push').mockResolvedValue({ items: [draft] });
  const pending = replica.pending();
  jobs.register(first);
  expect((await jobs.run(() => source)).results[0]?.state).toBe('synced');
  expect(pull).toHaveBeenCalledWith(1, 100, '1.' + checkpoint);
  expect(push).toHaveBeenCalledWith(pending, '1.' + checkpoint);
});

it('restores only opted-in zones under the exact account and grant and preserves edits on removal', async () => {
  const path = onDisk();
  const { db, driver, jobs } = open(path);
  const replica = new OfflineReplica(driver, first, provider(first));
  const draft = replica.create('tupa.task', { title: 'private' });
  const original = replica.pending();
  jobs.register({ ...first, origin: owner.origin + ':443/' });
  jobs.register(first);
  for (const other of [
    { ...first, accountId: 'other' },
    { ...first, grantId: 'guest' },
    { ...first, origin: 'https://other.test' },
  ]) {
    const separate = new BackgroundSync(driver, other);
    expect(separate.list()).toEqual([]);
    separate.register(other);
    expect(() => jobs.register(other)).toThrow('scope_mismatch');
    expect(() => jobs.unregister(other)).toThrow('scope_mismatch');
  }
  expect(() => jobs.register({ ...first, origin: 'https://secret@example.test' })).toThrow(
    'invalid_profile',
  );
  db.close();
  const resumed = open(path);
  expect(resumed.jobs.list()).toEqual([first]);
  const foreign = provider({ ...first, accountId: 'other' });
  const pull = vi.spyOn(foreign, 'pull');
  const result = await resumed.jobs.run(() => foreign);
  expect(result.results).toEqual([{ zoneId: first.zoneId, state: 'failed' }]);
  expect(pull).not.toHaveBeenCalled();
  resumed.jobs.clear();
  expect(resumed.jobs.list()).toEqual([]);
  const local = new OfflineReplica(resumed.driver, first, provider(first));
  expect(local.pending()).toEqual(original);
  expect(local.get(draft.id)).toEqual(draft);
});

it('serializes two connections to the same profile and recovers expired leases across restarts', async () => {
  const path = onDisk();
  const a = open(path),
    b = open(path);
  a.jobs.register(first);
  const gate = Promise.withResolvers<SyncProvider>();
  const active = a.jobs.run(() => gate.promise);
  const other = vi.fn((s: ReplicaScope) => provider(s));
  expect(await b.jobs.run(other)).toEqual({ state: 'busy', results: [] });
  expect(other).not.toHaveBeenCalled();
  gate.resolve(provider(first));
  expect((await active).results[0]?.state).toBe('synced');
  a.db.exec("UPDATE tupa_background_runs_v1 SET owner='abandoned', expires=1");
  a.db.close();
  expect((await b.jobs.run(other)).results[0]?.state).toBe('synced');
});

it('isolates failures, redacts provider errors and rotates bounded rounds even after restart', async () => {
  const path = onDisk();
  const { db, jobs } = open(path);
  jobs.register(first);
  jobs.register(second);
  const resolve = (s: ReplicaScope) => {
    if (s.zoneId === first.zoneId) throw Error('private error detail');
    return provider(s);
  };
  expect(await jobs.run(resolve)).toEqual({
    state: 'finished',
    results: [
      { zoneId: first.zoneId, state: 'failed' },
      { zoneId: second.zoneId, state: 'synced', pending: 0 },
    ],
  });
  expect(await jobs.run(resolve, { maxZones: 1 })).toEqual({
    state: 'limited',
    results: [{ zoneId: first.zoneId, state: 'failed' }],
  });
  db.close();
  expect((await open(path).jobs.run(resolve, { maxZones: 1 })).results[0]?.zoneId).toBe(
    second.zoneId,
  );
});

it('times out a stuck push, moves on, ignores the late receipt and retries the original operations', async () => {
  vi.useFakeTimers();
  const { driver, jobs } = open();
  jobs.register(first);
  jobs.register(second);
  const records: CloudRecord[] = [];
  const remote = provider(first, records);
  const replica = new OfflineReplica(driver, first, remote);
  const draft = replica.create('tupa.task', { title: 'local' });
  const original = replica.pending();
  const gate = Promise.withResolvers<void>();
  let seen: AbortSignal | undefined;
  remote.push = async (operations) => {
    expect(operations).toEqual(original);
    records.push(draft);
    await gate.promise;
    return { items: [draft] };
  };
  const running = jobs.run(
    (s, signal) => {
      if (s.zoneId !== first.zoneId) return provider(s);
      seen = signal;
      return remote;
    },
    { zoneTimeoutMs: 100 },
  );
  await vi.advanceTimersByTimeAsync(100);
  expect((await running).results).toEqual([
    { zoneId: first.zoneId, state: 'timed_out' },
    { zoneId: second.zoneId, state: 'synced', pending: 0 },
  ]);
  expect(seen?.aborted).toBe(true);
  gate.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(replica.status()).toEqual({ cursor: 0, pending: 1 });
  expect(replica.pending()).toEqual(original);
  remote.push = async (operations) => {
    expect(operations).toEqual(original);
    return { items: [draft] };
  };
  expect(
    (await jobs.run((s) => (s.zoneId === first.zoneId ? remote : provider(s)))).results[0]?.state,
  ).toBe('synced');
  expect(replica.status()).toEqual({ cursor: 1, pending: 0 });
});

it('honors cancellation during credential lookup and does not start another zone', async () => {
  const { jobs } = open();
  jobs.register(first);
  jobs.register(second);
  const abort = new AbortController();
  const gate = Promise.withResolvers<SyncProvider>();
  const resolve = vi.fn(() => gate.promise);
  const running = jobs.run(resolve, { signal: abort.signal });
  abort.abort();
  expect(await running).toEqual({
    state: 'cancelled',
    results: [{ zoneId: first.zoneId, state: 'cancelled' }],
  });
  const late = provider(first);
  const pull = vi.spyOn(late, 'pull');
  gate.resolve(late);
  await jobs.run(resolve, { signal: abort.signal });
  expect(resolve).toHaveBeenCalledOnce();
  expect(pull).not.toHaveBeenCalled();
});

it('bounds a run by wall clock and provider calls, retaining committed pages and local edits', async () => {
  vi.useFakeTimers();
  const { jobs, driver } = open();
  jobs.register(first);
  jobs.register(second);
  const blocked = jobs.run(() => new Promise<SyncProvider>(() => {}), { timeoutMs: 20 });
  await vi.advanceTimersByTimeAsync(20);
  expect(await blocked).toEqual({
    state: 'timed_out',
    results: [{ zoneId: first.zoneId, state: 'timed_out' }],
  });
  jobs.unregister(second);
  const remote = provider(first);
  const replica = new OfflineReplica(driver, first, remote);
  const draft = replica.create('tupa.task', { title: 'local' });
  remote.pull = async (cursor = 0) => ({
    zoneId: first.zoneId,
    items: [{ seq: cursor + 1, record: draft }],
    cursor: cursor + 1,
    hasMore: true,
  });
  expect((await jobs.run(() => remote, { maxRequests: 2 })).results).toEqual([
    { zoneId: first.zoneId, state: 'limited' },
  ]);
  expect(replica.status()).toEqual({ cursor: 2, pending: 1 });
  await expect(jobs.run(() => remote, { maxRequests: 0 })).rejects.toThrow('invalid_budget');
});

it('invalidates an in-flight registration even if the same zone is added again', async () => {
  const { jobs, driver } = open();
  jobs.register(first);
  const remote = provider(first);
  const replica = new OfflineReplica(driver, first, remote);
  replica.create('tupa.task', { title: 'local' });
  const push = vi.spyOn(remote, 'push');
  remote.pull = async () => {
    jobs.unregister(first);
    jobs.register(first);
    return { zoneId: first.zoneId, items: [], cursor: 0, hasMore: false };
  };
  expect((await jobs.run(() => remote)).results[0]?.state).toBe('removed');
  expect(push).not.toHaveBeenCalled();
  expect(replica.pending()).toHaveLength(1);
});

it('resumes pending zone creation and blob upload, preserving paused records', async () => {
  const { jobs, driver } = open();
  const records: CloudRecord[] = [];
  const { scope, replica, record } = OfflineReplica.newZone(
    driver,
    owner,
    {
      ...provider(first),
      assertScope() {},
      async ensureZone() {
        throw Error('offline');
      },
      async upload() {
        throw Error('offline');
      },
    },
    'Zone',
    { type: 'tupa.trip', payload: { title: 'Trip' } },
  );
  const file = await replica.createWithAsset(
    'tupa.file',
    { title: 'Receipt' },
    new Uint8Array([1, 2]).buffer,
  );
  const task = replica.create('tupa.task', { title: 'hold' });
  replica.pauseRecord(task.id, [replica.pending().at(-1)!.op]);
  jobs.register(scope);
  const events: string[] = [];
  const remote = provider(scope, records);
  remote.ensureZone = async (name) => {
    events.push('zone');
    return { name, id: scope.zoneId };
  };
  remote.upload = async (hash, data) => {
    expect(hash).toEqual(file.payload.assetId);
    expect([...new Uint8Array(data)]).toEqual([1, 2]);
    events.push('upload');
  };
  remote.push = async (ops) => {
    expect(ops.map((op) => op.id)).toEqual([record.id, file.id]);
    events.push('push');
    records.push(record, file);
    return { items: records };
  };
  expect((await jobs.run(() => remote)).results).toEqual([
    { zoneId: scope.zoneId, state: 'synced', pending: 1 },
  ]);
  expect(events).toEqual(['zone', 'upload', 'push']);
  const hash = file.payload.assetId;
  if (typeof hash !== 'string') throw Error('missing_hash');
  expect(replica.pendingAsset(hash)).toBeUndefined();
  expect(replica.pending()[0]?.id).toBe(task.id);
});

it('defines a cold-start handler, serializes opt-in and reports scheduler failures', async () => {
  let active = false;
  let handler!: (event: { error?: unknown }) => Promise<number>;
  const registerTaskAsync = vi.fn(async () => {
    active = true;
  });
  const run = vi.fn(async () => ({ state: 'finished' as const, results: [] }));
  const setEnabled = defineSyncTask(
    'offline',
    {
      defineTask: (_, fn) => {
        handler = fn;
      },
      isTaskRegisteredAsync: async () => active,
    },
    {
      registerTaskAsync,
      unregisterTaskAsync: async () => {
        active = false;
      },
      BackgroundTaskResult: { Success: 1, Failed: 2 },
    },
    run,
  );
  expect(active).toBe(false);
  await Promise.all([setEnabled(true), setEnabled(true), setEnabled(false)]);
  expect(registerTaskAsync).toHaveBeenCalledTimes(1);
  expect(active).toBe(false);
  expect(await handler({ error: 'expired' })).toBe(2);
  expect(run).not.toHaveBeenCalled();
  run.mockRejectedValueOnce(Error('locked'));
  expect(await handler({})).toBe(2);
  expect(await handler({})).toBe(1);
});

it('persists bounded per-zone backoff, skips delayed work before rotating and clears on recovery', async () => {
  vi.useFakeTimers();
  const path = onDisk();
  const { jobs, db } = open(path);
  jobs.register(first);
  jobs.register(second);
  const options = { maxZones: 1, backoff: { initialMs: 100, maxMs: 150 } };
  const fail = vi.fn((scope: ReplicaScope) => {
    if (scope.zoneId === first.zoneId) throw Error('sensitive');
    return provider(scope);
  });
  const now = Date.now();
  await jobs.run(fail, options);
  expect(jobs.retries()).toEqual([
    { zoneId: first.zoneId, failures: 1, failedAt: now, retryAt: now + 100 },
  ]);
  db.close();
  const next = open(path).jobs;
  for (let i = 0; i < 3; i++)
    expect((await next.run(fail, options)).results).toEqual([
      { zoneId: second.zoneId, state: 'synced', pending: 0 },
    ]);
  await vi.advanceTimersByTimeAsync(100);
  await next.run(fail, options);
  expect(next.retries()).toEqual([
    { zoneId: first.zoneId, failures: 2, failedAt: now + 100, retryAt: now + 250 },
  ]);
  await vi.advanceTimersByTimeAsync(150);
  await next.run((scope) => provider(scope), { ...options, maxZones: 2 });
  expect(next.retries()).toEqual([]);
  expect(fail).toHaveBeenCalledTimes(5);
});

it('reserves part of a short deadline for healthy zones and rolls unused time forward', async () => {
  vi.useFakeTimers();
  const { jobs } = open();
  const third = { ...first, zoneId: '018f0553-d644-7777-bb00-ae3a56c4e3ab' };
  for (const zone of [first, second, third]) jobs.register(zone);
  const options = {
    fairShare: true,
    timeoutMs: 300,
    zoneTimeoutMs: 1000,
    backoff: { initialMs: 500, maxMs: 1000 },
  };
  const run = jobs.run(
    (scope) =>
      scope.zoneId === second.zoneId ? new Promise<SyncProvider>(() => {}) : provider(scope),
    options,
  );
  await vi.advanceTimersByTimeAsync(150);
  expect((await run).results.map((row) => row.state)).toEqual(['synced', 'timed_out', 'synced']);
  expect(jobs.retries()[0]?.zoneId).toBe(second.zoneId);
  expect(() => jobs.retryNow({ ...second, accountId: 'other' })).toThrow('scope_mismatch');
  jobs.retryNow(second);
  expect(jobs.retries()).toEqual([]);
});

it('isolates backoff across profiles and clears stale schedules on removal or clock rollback', async () => {
  vi.useFakeTimers();
  const { jobs, driver } = open();
  const other = new BackgroundSync(driver, { ...owner, grantId: 'other' });
  jobs.register(first);
  const options = { backoff: { initialMs: 500, maxMs: 2000 } };
  const failed = () => {
    throw Error('offline');
  };
  await jobs.run(failed, options);
  expect(other.retries()).toEqual([]);
  expect((await jobs.run(failed, options)).results).toEqual([]);
  vi.setSystemTime(Date.now() - 10000);
  expect((await jobs.run(failed, options)).results).toHaveLength(1);
  jobs.unregister(first);
  jobs.register(first);
  expect(jobs.retries()).toEqual([]);
  await expect(jobs.run(failed, { backoff: { initialMs: 100, maxMs: 10 } })).rejects.toThrow(
    'invalid_budget',
  );
  const stop = new AbortController();
  const run = jobs.run(() => new Promise<SyncProvider>(() => {}), {
    ...options,
    signal: stop.signal,
  });
  stop.abort();
  expect((await run).state).toBe('cancelled');
  expect(jobs.retries()).toEqual([]);
});
