/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, it, expect } from 'vite-plus/test';
import { fixture } from '../../../../server/runtime/test-installation';
import { planReminders, reminderChange } from '@tupa/schemas/reminders';
import { OfflineReplica, sqliteDriver } from './offline';
import { ReminderDispatch } from './reminder-dispatch';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});
const plan = planReminders({
  seriesId: '01900000-0000-7000-8000-000000000001',
  title: 'Private title',
  timeZone: 'Europe/London',
  localStart: '2028-01-01T10:00:00',
})[0]!;

async function setup() {
  const { client, platform } = await fixture();
  const { id: accountId, zoneId } = await client.account();
  const scope = { origin: platform.origin, accountId, zoneId };
  const root = mkdtempSync(join(tmpdir(), 'reminders-'));
  cleanup.push(() => rmSync(root, { force: true, recursive: true }));
  function open(device: string) {
    const db = new DatabaseSync(join(root, device + '.sqlite'));
    cleanup.push(() => {
      if (db.isOpen) db.close();
    });
    const driver = sqliteDriver(db);
    const replica = new OfflineReplica(driver, scope, client);
    const dispatch = new ReminderDispatch(driver, scope, device);
    return { db, driver, replica, dispatch };
  }
  return { open, client, scope };
}

it('persists opaque commands and delivers a selected occurrence at most once per acknowledged version', async () => {
  const { open } = await setup();
  const a = open('phone');
  const record = a.replica.create(plan.type, plan.payload, plan.source);
  const target = [{ recordId: record.id, devices: ['phone'] }];
  a.dispatch.refresh(a.replica, target);
  const [first] = a.dispatch.pending();
  expect(first!.action).toBe('schedule');
  expect(Object.keys(first!).sort()).toEqual(['action', 'command', 'key']);
  expect(JSON.stringify(a.db.prepare('SELECT * FROM tupa_dispatch_slots_v1').all())).not.toContain(
    'Private title',
  );
  a.db.close();
  const { dispatch, replica } = open('phone');
  dispatch.refresh(replica, target);
  expect(dispatch.pending()).toEqual([first]);
  expect(dispatch.resolve(replica, first!)).toEqual({ recordId: record.id, due: plan.payload.due });
  expect(dispatch.acknowledge(first!)).toBe(true);
  expect(dispatch.pending()).toEqual([]);
  expect(dispatch.delivered(replica, first!)).toBe(true);
  expect(dispatch.delivered(replica, first!)).toBe(false);
  dispatch.refresh(replica, target);
  expect(dispatch.resolve(replica, first!)).toBeUndefined();
  expect(dispatch.pending()).toEqual([]);
  expect(replica.pending()).toHaveLength(1);
});

it('refreshes after remote snooze, retargeting, completion and cancellation without syncing receipts', async () => {
  const { open, client } = await setup();
  const phone = open('phone'),
    tablet = open('tablet');
  const record = phone.replica.create(plan.type, plan.payload, plan.source);
  const recordId = record.id;
  await phone.replica.sync();
  await tablet.replica.sync();
  const all = [{ recordId, devices: ['phone', 'tablet'] }];
  const schedule = [{ recordId, devices: ['tablet'] }];
  for (const local of [phone, tablet]) local.dispatch.refresh(local.replica, schedule);
  expect(phone.dispatch.pending()).toEqual([]);
  const first = tablet.dispatch.pending()[0]!;
  tablet.dispatch.acknowledge(first);
  const due = '2028-01-02T15:00:00Z';
  phone.replica.update(recordId, reminderChange(record.payload, { snoozeUntil: due }));
  await phone.replica.sync();
  await tablet.replica.sync();
  expect(tablet.dispatch.resolve(tablet.replica, first)).toBeUndefined();
  for (const local of [phone, tablet]) local.dispatch.refresh(local.replica, all);
  const updated = tablet.dispatch.pending()[0]!;
  expect(updated.key).toEqual(first.key);
  expect(updated.command).not.toEqual(first.command);
  expect(tablet.dispatch.acknowledge(first)).toBe(false);
  expect(tablet.dispatch.resolve(tablet.replica, updated)?.due).toBe(due);
  phone.dispatch.refresh(phone.replica, schedule);
  expect(phone.dispatch.pending()[0]!.action).toBe('cancel');
  phone.replica.update(recordId, reminderChange(record.payload, 'completed'));
  await phone.replica.sync();
  await tablet.replica.sync();
  tablet.dispatch.refresh(tablet.replica, schedule);
  expect(tablet.dispatch.pending()).toEqual([
    { key: first.key, command: expect.any(String), action: 'cancel' },
  ]);
  expect(tablet.dispatch.delivered(tablet.replica, updated)).toBe(false);
  expect((await client.pull()).items).toHaveLength(3);
  expect(tablet.replica.pending()).toHaveLength(0);
});

it('persists sign-out cancellations, blocks stale workers and requires explicit reauthorization', async () => {
  const { open } = await setup();
  const { dispatch, replica } = open('phone');
  const { id } = replica.create('tupa.reminder', { title: 'Private', due: '2028-01-01T10:00:00Z' });
  const targets = [{ recordId: id, devices: ['phone'] }];
  dispatch.refresh(replica, targets);
  const schedule = dispatch.pending()[0]!;
  const stale = open('phone');
  dispatch.revoke();
  expect(stale.dispatch.resolve(stale.replica, schedule)).toBeUndefined();
  expect(() => stale.dispatch.refresh(stale.replica, targets)).toThrow('dispatch_revoked');
  expect(() => stale.dispatch.authorize()).toThrow('dispatch_revoked');
  const after = open('phone');
  const cancel = after.dispatch.pending()[0]!;
  expect(cancel).toMatchObject({ action: 'cancel', key: schedule.key });
  expect(after.dispatch.acknowledge(schedule)).toBe(false);
  expect(after.dispatch.acknowledge(cancel)).toBe(true);
  expect(() => after.dispatch.refresh(after.replica, targets)).toThrow('dispatch_revoked');
  after.dispatch.authorize();
  after.dispatch.refresh(after.replica, targets);
  expect(after.dispatch.pending()[0]?.action).toBe('schedule');
  expect(replica.pending()).toHaveLength(1);
});

it('isolates accounts and grants, rolls back malformed plans and cancels tombstones', async () => {
  const { open, scope } = await setup();
  const { dispatch, replica, driver } = open('phone');
  const { id } = replica.create(plan.type, plan.payload);
  const targets = [{ recordId: id, devices: ['phone'] }];
  dispatch.refresh(replica, targets);
  const before = dispatch.pending();
  for (const change of [
    { grantId: 'guest' },
    { accountId: 'other' },
    { origin: 'https://other.example' },
  ]) {
    const other = new ReminderDispatch(driver, { ...scope, ...change }, 'phone');
    expect(other.pending()).toEqual([]);
    expect(() => other.refresh(replica, targets)).toThrow('scope_mismatch');
  }
  expect(() => dispatch.refresh(replica, [...targets, ...targets])).toThrow('invalid_targets');
  expect(dispatch.pending()).toEqual(before);
  replica.delete(id);
  expect(dispatch.resolve(replica, before[0]!)).toBeUndefined();
  dispatch.refresh(replica, targets);
  expect(dispatch.pending()[0]).toMatchObject({ action: 'cancel', key: before[0]!.key });
});
