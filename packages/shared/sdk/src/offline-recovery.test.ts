/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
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
    // Force short pages while preserving the committed history across retries.
    pull: vi.fn((cursor?: number, _limit?: number, checkpoint?: string) =>
      bound.pull(cursor, 30, checkpoint),
    ),
  };
  const open = () => new OfflineReplica(driver, scope, provider);
  return { client, scope, provider, driver, open };
}

it('keeps the previous revision through a restart and multiple offline edits to linked facts', async () => {
  const { client, open } = await setup();
  const participantId = (await client.create('tupa.participant', { name: 'Reader' })).id;
  const bookId = (await client.create('tupa.book', { title: 'Guide' })).id;
  const placeId = (await client.create('tupa.place', { name: 'Museum' })).id;
  const visit = await client.create('tupa.visit', {
    visit: { participantId, placeId, day: '2027-01-01', selected: true },
  });
  const highlight = await client.create('tupa.highlight', {
    highlight: { participantId, bookId, excerpt: 'One line', selected: true },
  });
  const replica = open();
  await replica.sync();
  for (const fact of [visit, highlight]) {
    replica.delete(fact.id);
    replica.restore(fact.id);
  }
  const again = open();
  for (const fact of [visit, highlight]) {
    const changes = again.pending().filter((edit) => edit.id === fact.id);
    expect(changes.map((edit) => edit.expected)).toEqual([fact.updatedAt, changes[0]!.clock]);
  }
  // The server committed both changes before the device lost its receipt.
  await client.push(again.pending());
  await again.catchUp();
  for (const fact of [visit, highlight]) {
    const review = open().reviewPending(fact.id);
    expect(review.confirmed?.updatedAt).toBe(review.local.updatedAt);
    expect(review.revisionConflict).toBe(false);
    expect(review.deletionSuperseded).toBe(false);
    expect(
      open()
        .pendingReviews()
        .items.find((item) => item.id === fact.id)?.revisionConflict,
    ).toBe(false);
  }
  await again.sync();
  expect(again.pending()).toEqual([]);
  for (const fact of [visit, highlight]) {
    expect(await client.get(fact.id)).toMatchObject({ deleted: false, payload: fact.payload });
  }

  // A different device withdrew its selection while this deletion waited offline.
  again.delete(visit.id);
  const pending = again.pending();
  const remote = await client.get(visit.id);
  await client.revise(remote, {
    patch: { visit: { participantId, placeId, day: '2027-01-01', selected: false } },
  });
  await expect(again.sync()).rejects.toThrow('revision_conflict');
  expect(open().pending()).toEqual(pending);
  expect(open().reviewPending(visit.id).revisionConflict).toBe(true);
  expect(open().pendingReviews().items[0]).toMatchObject({ id: visit.id, revisionConflict: true });
  expect(await client.get(visit.id)).toMatchObject({
    deleted: false,
    payload: { visit: { selected: false } },
  });
});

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
  expect(open().pendingReviews().items[0]).toMatchObject({
    supersededFields: 3,
    deletionSuperseded: false,
  });
  expect(review.confirmed?.payload.title).toBe('cloud');
  expect(review.local.payload.title).toBe('draft');
  expect(() => replica.reassert(review, ['other'])).toThrow('invalid_review_fields');
  replica.reassert(review, ['title', 'tag']);
  expect(replica.pending()[0]).toEqual(original);
  expect(replica.pending()[1]).toMatchObject({ patch: { title: 'draft' }, unset: ['tag'] });
  expect(replica.paused()).toEqual([record.id]);
  expect(open().pendingReviews().items[0]?.supersededFields).toBe(1);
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

it('bounds long outbox drains independently of held records across reopens', async () => {
  const { open, provider } = await setup();
  const local = open();
  const held = local.create('tupa.task', { title: 'hold' });
  local.pauseRecord(held.id, [local.pending()[0]!.op]);
  for (let i = 0; i < 23; i++) local.create('tupa.task', { title: 'Task ' + i });
  await expect(local.syncBatches(0)).rejects.toThrow('invalid_budget');
  expect(await local.syncBatches(2)).toMatchObject({ pending: 4, more: true });
  expect(provider.push).toHaveBeenCalledTimes(2);
  expect(await open().syncBatches()).toMatchObject({ pending: 1, more: false });
  expect(open().paused()).toEqual([held.id]);
});

it('corrects a rejected repayment only against the reviewed ledger and preserves the original intent', async () => {
  const { open, client, driver } = await setup();
  const to = (await client.create('tupa.participant', { name: 'A' })).id;
  const from = (await client.create('tupa.participant', { name: 'B' })).id;
  const money = { currency: 'JPY', day: '2027-03-01' };
  const purchaseId = (
    await client.create('tupa.purchase', {
      purchase: {
        ...money,
        payer: to,
        totalMinor: 100,
        shares: [{ participant: from, minor: 100 }],
      },
    })
  ).id;
  const payment = (minor: number) => ({ repayment: { ...money, from, to, purchaseId, minor } });
  const replica = open();
  const { id } = replica.create('tupa.repayment', payment(120));
  const prior = replica.pending()[0]!;
  expect(() => replica.previewCorrection(id, payment(60))).toThrow('correction_unavailable');
  await expect(replica.sync()).rejects.toThrow('overpayment');
  const next = open();
  expect(() => next.previewCorrection(id, payment(101))).toThrow('inconsistent_repayments');
  const stale = next.previewCorrection(id, payment(60));
  await client.create('tupa.repayment', payment(20));
  await next.catchUp();
  expect(() => next.correctRejected(stale, { confirm: true, op: prior.op })).toThrow(
    'review_changed',
  );
  next.pauseRecord(id, [prior.op]);
  const plan = next.previewCorrection(id, payment(60));
  expect(plan.dependencies).toHaveLength(2);
  expect(() => next.correctRejected(plan, { confirm: true, op: 'wrong' })).toThrow(
    'confirmation_required',
  );
  driver.exec(
    "CREATE TEMP TRIGGER fail BEFORE INSERT ON tupa_outbox_v1 BEGIN SELECT RAISE(ABORT,'disk_full'); END",
  );
  expect(() => next.correctRejected(plan, { confirm: true, op: prior.op })).toThrow('disk_full');
  expect(next.pending()).toEqual([prior]);
  expect(next.correctedEdits(id)).toEqual([]);
  driver.exec('DROP TRIGGER fail');
  next.correctRejected(plan, { confirm: true, op: prior.op });
  expect(next.pending()[0]!.op).not.toBe(prior.op);
  expect(next.paused()).toEqual([id]);
  next.resumeRecord(id);
  await next.sync();
  expect((await client.get(id)).payload).toEqual(payment(60));
  expect(open().correctedEdits(id)).toEqual([{ reason: 'overpayment', original: prior }]);
});

it('requires deliberate release for a repaired selection and refuses obsolete rejection evidence', async () => {
  const { open, client, provider } = await setup();
  const participantId = (await client.create('tupa.participant', { name: 'A' })).id;
  const placeId = (await client.create('tupa.place', { name: 'A' })).id;
  const replica = open();
  const visit = { participantId, placeId, selected: true, day: '2027-01-01' };
  const { id } = replica.create('tupa.visit', { visit: { ...visit, placeId: participantId } });
  await expect(replica.sync()).rejects.toThrow('invalid_fact_reference');
  const review = replica.previewCorrection(id, { visit });
  expect(() => replica.correctRejected(review, { confirm: true, op: review.op })).toThrow(
    'confirmation_required',
  );
  provider.push.mockRejectedValueOnce(Error('disconnected'));
  await expect(replica.sync()).rejects.toThrow('disconnected');
  expect(() =>
    replica.correctRejected(review, { confirm: true, op: review.op, releaseSelection: true }),
  ).toThrow('correction_unavailable');
  await expect(replica.sync()).rejects.toThrow('invalid_fact_reference');
  const repaired = replica.previewCorrection(id, { visit });
  replica.correctRejected(repaired, { confirm: true, op: review.op, releaseSelection: true });
  await replica.sync();
  expect((await client.get(id)).payload).toEqual({ visit });
});
