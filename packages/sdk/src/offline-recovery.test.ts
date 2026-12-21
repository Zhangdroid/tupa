/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../server/runtime/test-installation';
import { CloudError } from './index';
import { OfflineReplica, sqliteDriver } from './offline';

const databases: DatabaseSync[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});
async function setup() {
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const db = new DatabaseSync(':memory:');
  databases.push(db);
  const driver = sqliteDriver(db);
  const bound = client.syncProvider(scope);
  const provider = {
    ...bound,
    push: vi.fn(bound.push.bind(bound)),
    pull: vi.fn(bound.pull.bind(bound)),
  };
  const open = () => new OfflineReplica(driver, scope, provider);
  return { client, scope, provider, driver, open };
}

it('resumes a bounded feed catch-up after an interrupted page without sending queued changes', async () => {
  const { provider, open, client } = await setup();
  for (let i = 0; i < 61; i++) await client.create('tupa.task', { title: 'remote ' + i });
  const replica = open();
  const { id } = replica.create('tupa.task', { title: 'draft' });
  const pending = replica.pending();
  await expect(replica.catchUp(0)).rejects.toThrow('invalid_budget');
  const first = replica.catchUp(1);
  await expect(replica.sync()).rejects.toThrow('sync_in_progress');
  const { cursor } = await first;
  expect(cursor).toBeGreaterThan(0);
  expect(replica.list()).toHaveLength(31);
  provider.pull.mockRejectedValueOnce(Error('private network details'));
  await expect(replica.catchUp(1)).rejects.toThrow();
  const resumed = open();
  expect(resumed.status()).toEqual({ cursor, pending: 1 });
  expect(await resumed.catchUp(1)).toMatchObject({ more: true, pending: 1 });
  expect(await resumed.catchUp(1)).toMatchObject({ more: false, pending: 1 });
  expect(resumed.get(id)?.payload.title).toBe('draft');
  expect(resumed.pending()).toEqual(pending);
  expect(provider.push).not.toHaveBeenCalled();
  expect(resumed.list({ limit: 70 })).toHaveLength(62);
  await resumed.sync();
  expect(resumed.diagnostics()).toMatchObject({
    pending: 0,
    action: null,
    lastSyncMs: expect.any(Number),
  });
});

it('reports only safe counters and a verified failed operation through scoped local pagination', async () => {
  const { scope, driver, open, provider } = await setup();
  const replica = open();
  for (let i = 0; i < 5; i++) replica.create('tupa.task', { title: 'secret content' });
  const target = replica.pending()[3]!;
  replica.update(target.id, { done: true });
  const failure = new CloudError(409, 'secret details', { id: target.id, op: target.op, index: 3 });
  provider.push.mockRejectedValueOnce(failure);
  await expect(replica.sync()).rejects.toBe(failure);
  const again = open();
  const diagnostics = again.diagnostics();
  expect(diagnostics).toMatchObject({
    pending: 6,
    pendingRecords: 5,
    action: 'review_record',
    lastFailureMs: expect.any(Number),
  });
  for (const value of [target.id, target.op, scope.origin, scope.accountId, scope.zoneId, 'secret'])
    expect(JSON.stringify(diagnostics)).not.toContain(value);
  const first = again.recoveryPage({ limit: 3 });
  const second = again.recoveryPage({ after: first.next!, limit: 3 });
  expect(second.next).toBeUndefined();
  expect([...first.items, ...second.items].filter((row) => row.failed)).toEqual([
    { id: target.id, pending: 2, failed: true, paused: false },
  ]);
  const another = new OfflineReplica(
    driver,
    { ...scope, accountId: 'other' },
    { pull: provider.pull, push: provider.push },
  );
  expect(another.diagnostics()).toMatchObject({ pending: 0, action: null, lastFailureMs: null });
  expect(another.recoveryPage().items).toEqual([]);
  provider.push.mockRejectedValueOnce(
    new CloudError(401, 'secret', { id: target.id, op: 'wrong', index: 3 }),
  );
  await expect(again.sync()).rejects.toThrow();
  expect(again.diagnostics().action).toBe('sign_in');
  expect(again.recoveryPage().items.every((row) => !row.failed)).toBe(true);
});

it('reasserts only reviewed losing values and removals while keeping holds and original operation IDs', async () => {
  const { open, client } = await setup();
  const record = await client.create('tupa.task', {
    title: 'original',
    tag: 'remove',
    done: false,
  });
  const replica = open();
  await replica.sync();
  replica.update(record.id, { title: 'draft', done: true }, ['tag']);
  const original = replica.pending()[0]!;
  replica.pauseRecord(record.id, [original.op]);
  const stamp = Number(original.clock!.slice(0, 13)) + 1000;
  const op = '018f0553-d644-7777-bb00-ae3a56c4e3a1';
  await client.push([
    {
      id: record.id,
      op,
      clock: stamp + '-000000-' + op,
      patch: { title: 'cloud', tag: 'remote', done: false },
    },
  ]);
  await replica.catchUp();
  const review = replica.reviewPending(record.id);
  expect(review.superseded).toEqual(['done', 'tag', 'title']);
  expect(review.confirmed?.payload.title).toBe('cloud');
  expect(review.local.payload.title).toBe('draft');
  expect(() => replica.reassert(review, ['other'])).toThrow('invalid_review_fields');
  replica.reassert(review, ['title', 'tag']);
  expect(replica.pending()[0]).toEqual(original);
  expect(replica.pending()[1]).toMatchObject({ patch: { title: 'draft' }, unset: ['tag'] });
  expect(replica.paused()).toEqual([record.id]);
  expect(() => replica.reassert(review, ['title'])).toThrow('review_changed');
  replica.resumeRecord(record.id);
  await replica.sync();
  expect((await client.get(record.id)).payload).toEqual({ title: 'draft', done: false });
});

it('rejects a changed server snapshot even when a lower field clock leaves the revision unchanged', async () => {
  const { open, client } = await setup();
  const { id } = await client.create('tupa.task', { title: 'initial' });
  const replica = open();
  await replica.sync();
  replica.update(id, { title: 'draft' });
  const [change] = replica.pending();
  const time = Number(change!.clock!.slice(0, 13));
  const op = '018f0553-d644-7777-bb00-ae3a56c4e3a2';
  await client.push([{ id, op, clock: time + 3000 + '-000000-' + op, patch: { title: 'server' } }]);
  await replica.catchUp();
  const review = replica.reviewPending(id);
  await client.push([
    {
      id,
      op: op.slice(0, -1) + '3',
      clock: time + 2000 + '-000000-' + op,
      patch: { other: 'later' },
    },
  ]);
  await replica.catchUp();
  expect(replica.confirmed(id)?.updatedAt).toBe(review.confirmed?.updatedAt);
  expect(() => replica.reassert(review, ['title'])).toThrow('review_changed');
  expect(replica.pending()).toEqual([change]);
});
