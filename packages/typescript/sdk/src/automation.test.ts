/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, it, expect, vi } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { OfflineReplica, sqliteDriver } from './offline';
import { LocalAutomation, type AutomationPreview, type AutomationAccess } from './automation';
import { uuid7 } from './uuid';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});
const title = 'Review packing list';
const start = '2028-02-03T11:20:00+05:45';
async function setup() {
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const dir = mkdtempSync(join(tmpdir(), 'rule-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const bound = client.syncProvider(scope);
  const provider = {
    ...bound,
    pull: vi.fn(bound.pull.bind(bound)),
    push: vi.fn(bound.push.bind(bound)),
  };
  function open() {
    const db = new DatabaseSync(join(dir, 'offline.sqlite'));
    cleanup.push(() => {
      if (db.isOpen) db.close();
    });
    const replica = new OfflineReplica(sqliteDriver(db), scope, provider);
    return { db, replica };
  }
  const { replica, db } = open();
  const { id } = replica.create('tupa.booking', {
    title: 'Private booking',
    start,
    notes: 'Confidential notes',
  });
  const ruleId = uuid7();
  const grant: AutomationAccess = {
    ...scope,
    grantId: uuid7(),
    revision: '1',
    expiresAt: Date.now() + 60000,
    recordId: id,
    rule: { id: ruleId, sourceType: 'tupa.booking', target: 'tupa.task', title },
  };
  const current = vi.fn<() => AutomationAccess | undefined>(() => grant);
  const rules = new LocalAutomation(replica, scope, current);
  const preview = async () => {
    const result = await rules.preview(ruleId, id);
    if (result.state !== 'review') throw Error('missing_review');
    return result.preview;
  };
  return { client, provider, scope, replica, db, open, id, grant, current, rules, ruleId, preview };
}
const approval = ({ fingerprint }: AutomationPreview) => ({
  action: 'create' as const,
  confirm: true as const,
  fingerprint,
});

it('requires the exact local approval and creates once across racing connections, restarts and later edits', async () => {
  const { provider, scope, replica, db, id, ruleId, current, rules, preview, open, client } =
    await setup();
  const before = replica.pending();
  const plan = await preview();
  expect(plan.draft).toEqual({ type: 'tupa.task', payload: { title } });
  expect(JSON.stringify(plan)).not.toContain('Confidential');
  expect(JSON.stringify(plan)).not.toContain('Private booking');
  expect(() => rules.approve(plan, { ...approval(plan), fingerprint: 'different' })).toThrow(
    'automation_confirmation_required',
  );
  const changed = structuredClone(plan);
  changed.draft.payload.title = 'Unreviewed';
  expect(() => rules.approve(changed, approval(plan))).toThrow('review_changed');
  expect(replica.pending()).toEqual(before);
  const concurrent = new LocalAutomation(open().replica, scope, current);
  const other = await concurrent.preview(ruleId, id);
  if (other.state !== 'review') throw Error('missing_review');
  const record = rules.approve(plan, approval(plan));
  expect(record.created).toBe(true);
  expect(concurrent.approve(other.preview, approval(other.preview))).toEqual({
    id: record.id,
    created: false,
  });
  expect(rules.approve(plan, approval(plan))).toEqual({ id: record.id, created: false });
  expect(replica.pending()).toHaveLength(2);
  expect(provider.pull).not.toHaveBeenCalled();
  expect(provider.push).not.toHaveBeenCalled();
  db.close();
  const reopened = open();
  const next = new LocalAutomation(reopened.replica, scope, current);
  expect(() => next.approve(plan, approval(plan))).toThrow('review_changed');
  reopened.replica.update(record.id, { title: 'Edited manually' });
  expect(await next.preview(ruleId, id)).toEqual({ state: 'existing', id: record.id });
  await reopened.replica.sync();
  expect((await client.get(record.id)).payload.title).toBe('Edited manually');
  reopened.replica.delete(record.id);
  expect(await next.preview(ruleId, id)).toEqual({ state: 'existing', id: record.id });
  expect(reopened.replica.get(record.id)?.deleted).toBe(true);
});

it('uses an explicit elapsed-minute offset and creates a single scheduled occurrence without delivering it', async () => {
  const { grant, replica, rules, preview } = await setup();
  grant.rule = { ...grant.rule, target: 'tupa.reminder', offsetMinutes: -45 };
  const plan = await preview();
  const due = '2028-02-03T04:50:00.000Z';
  expect(plan.draft).toMatchObject({
    type: 'tupa.reminder',
    payload: { title, due, reminderV1: { state: 'scheduled', occurrence: 0, originalDue: due } },
  });
  const { id } = rules.approve(plan, approval(plan));
  expect(replica.get(id)?.payload).toEqual(plan.draft.payload);
  rules.cancel(plan);
  expect(replica.pending()).toHaveLength(2);
});

it('invalidates edited sources, cancellations, deletion and active previews on sign-out', async () => {
  const { replica, rules, preview, ruleId, id } = await setup();
  const plan = await preview();
  replica.update(id, { notes: 'Changed unrelated field' });
  expect(() => rules.approve(plan, approval(plan))).toThrow('review_changed');
  const dismissed = await preview();
  rules.cancel(dismissed);
  expect(() => rules.approve(dismissed, approval(dismissed))).toThrow('review_changed');
  const waiting = preview();
  rules.clear();
  await expect(waiting).rejects.toThrow('review_changed');
  const before = await preview();
  replica.update(id, { status: 'CANCELLED' });
  expect(() => rules.approve(before, approval(before))).toThrow('review_changed');
  expect(await rules.preview(ruleId, id)).toMatchObject({
    state: 'ineligible',
    reason: 'inactive',
  });
  replica.update(id, {}, ['status', 'start']);
  expect(await rules.preview(ruleId, id)).toMatchObject({
    state: 'ineligible',
    reason: 'unscheduled',
  });
  replica.update(id, { start });
  const deleted = await preview();
  replica.delete(id);
  expect(() => rules.approve(deleted, approval(deleted))).toThrow('review_changed');
  expect(replica.list({ type: 'tupa.task' })).toEqual([]);
});

it('enforces live explicit authorization before reading and again on approval', async () => {
  const { grant, current, replica, rules, preview, scope } = await setup();
  const read = vi.spyOn(replica, 'get');
  for (const invalid of [
    undefined,
    { ...grant, expiresAt: 1 },
    { ...grant, accountId: uuid7() },
    { ...grant, zoneId: uuid7() },
    { ...grant, recordId: uuid7() },
    { ...grant, origin: 'https://other.example' },
    { ...grant, token: 'forbidden' },
  ]) {
    current.mockReturnValueOnce(invalid);
    await expect(preview()).rejects.toThrow('automation_access_denied');
  }
  expect(read).not.toHaveBeenCalled();
  expect(() => new LocalAutomation(replica, { ...scope, grantId: uuid7() }, current)).toThrow(
    'scope_mismatch',
  );
  const plan = await preview();
  current.mockReturnValueOnce(undefined);
  expect(() => rules.approve(plan, approval(plan))).toThrow('automation_access_denied');
  expect(() => rules.approve(plan, approval(plan))).toThrow('review_changed');
  const next = await preview();
  grant.revision = '2';
  expect(() => rules.approve(next, approval(next))).toThrow('review_changed');
  expect(replica.pending()).toHaveLength(1);
});

it('rolls back a failed commit and never changes the source to mark progress', async () => {
  const { db, rules, preview, replica, id } = await setup();
  const original = replica.get(id);
  const plan = await preview();
  db.exec(
    "CREATE TEMP TRIGGER fail BEFORE INSERT ON tupa_docs_v1 BEGIN SELECT RAISE(ABORT,'disk_full'); END",
  );
  expect(() => rules.approve(plan, approval(plan))).toThrow('disk_full');
  expect(replica.pending()).toHaveLength(1);
  expect(replica.get(id)).toEqual(original);
  db.exec('DROP TRIGGER fail');
  const fresh = await preview();
  expect(rules.approve(fresh, approval(fresh)).created).toBe(true);
});

it('invalidates a scheduled event review when its permission or local snapshot changes', async () => {
  const { grant, current, replica, rules, ruleId } = await setup();
  const event = replica.create('tupa.event', {
    title: 'Private event',
    start,
    location: { lat: 0, lng: 0 },
  });
  grant.recordId = event.id;
  grant.rule = { id: ruleId, sourceType: 'tupa.event', target: 'tupa.task', title: 'Check in' };
  const result = await rules.preview(ruleId, event.id);
  if (result.state !== 'review') throw Error('missing_review');
  expect(rules.isCurrent(result.preview)).toBe(true);
  expect(JSON.stringify(result.preview)).not.toContain('location');
  current.mockReturnValueOnce(undefined);
  expect(rules.isCurrent(result.preview)).toBe(false);
  expect(rules.isCurrent(result.preview)).toBe(false);
  const updated = await rules.preview(ruleId, event.id);
  if (updated.state !== 'review') throw Error('missing_review');
  replica.update(event.id, { title: 'Later' });
  expect(rules.isCurrent(updated.preview)).toBe(false);
  expect(replica.pending()).toHaveLength(3);
});

it('preserves both decisions for review after two disconnected devices approve independently', async () => {
  const { client, scope, current, replica, rules, preview, ruleId, id } = await setup();
  await replica.sync();
  const db = new DatabaseSync(':memory:');
  cleanup.push(() => db.close());
  const second = new OfflineReplica(sqliteDriver(db), scope, client);
  await second.sync();
  const other = new LocalAutomation(second, scope, current);
  const a = await preview();
  const b = await other.preview(ruleId, id);
  if (b.state !== 'review') throw Error('missing_review');
  expect(a.source).toBe(b.preview.source);
  const first = rules.approve(a, approval(a));
  const local = other.approve(b.preview, approval(b.preview));
  await replica.sync();
  await expect(second.sync()).rejects.toThrow('duplicate_source');
  expect(second.pending().map((edit) => edit.id)).toEqual([local.id]);
  expect(second.confirmed(first.id)?.source).toBe(a.source);
  await expect(other.preview(ruleId, id)).rejects.toThrow('ambiguous_automation_output');
  expect(
    (await client.zoneRecords(scope.zoneId)).items.filter((r) => r.type === 'tupa.task'),
  ).toHaveLength(1);
});
