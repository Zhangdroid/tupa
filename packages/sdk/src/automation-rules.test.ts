/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect, afterEach, vi } from 'vite-plus/test';
import { LocalRuleBook, type AutomationAccess, type AutomationRule } from './automation';
import { OfflineReplica, sqliteDriver } from './offline';
import { revokeReplica } from './revocation';
import { uuid7 } from './uuid';

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});
function setup() {
  const scope = { origin: 'https://example.test', accountId: uuid7(), zoneId: uuid7() };
  const root = mkdtempSync(join(tmpdir(), 'rules-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const current = vi.fn<(_rule: string, key: string) => AutomationAccess | undefined>();
  const network = vi.fn(async () => {
    throw Error('unexpected_network');
  });
  function open(profile = scope) {
    const db = new DatabaseSync(join(root, 'owner.sqlite'));
    cleanups.push(() => {
      if (db.isOpen) db.close();
    });
    const driver = sqliteDriver(db);
    const replica = new OfflineReplica(driver, profile, { push: network, pull: network });
    const book = new LocalRuleBook(driver, replica, profile, current);
    return { db, driver, replica, book };
  }
  const first = open();
  const input = {
    title: 'Private booking',
    notes: 'Confidential notes',
    start: '2027-03-11T10:00:00+01:00',
  };
  const event = first.replica.create('tupa.booking', input);
  const rule: AutomationRule = {
    id: uuid7(),
    sourceType: 'tupa.booking',
    title: 'Check in',
    target: 'tupa.reminder',
    offsetMinutes: -60,
  };
  const grant = {
    ...scope,
    rule,
    recordId: event.id,
    grantId: uuid7(),
    expiresAt: Date.now() + 60000,
    revision: 'grant-1',
  };
  current.mockImplementation((_id, key) => (key === event.id ? grant : undefined));
  return { ...first, scope, rule, grant, current, input, event, open, network };
}

it('persists only the rule and simulates an explicit selection without grants or writes', async () => {
  const { book, db, event, rule, grant, current, open, network, input, replica } = setup();
  const inactive = replica.create('tupa.booking', { ...input, status: 'cancelled' });
  const saved = book.save(rule, { expectedRevision: null, paused: false });
  expect(current).not.toHaveBeenCalled();
  const rows = db.prepare('SELECT * FROM tupa_automation_rules_v1').all();
  for (const secret of [grant.grantId, event.id, 'Confidential', 'grant-1'])
    expect(JSON.stringify(rows)).not.toContain(secret);
  const pending = replica.pending();
  db.close();
  const next = open();
  expect(next.book.list()).toEqual([saved]);
  const unknown = uuid7();
  const read = vi.spyOn(next.replica, 'get');
  current.mockImplementation((_id, key) =>
    key === unknown ? undefined : { ...grant, recordId: key },
  );
  const result = await next.book.simulate(rule.id, saved.revision, [
    event.id,
    unknown,
    inactive.id,
  ]);
  expect(result.steps).toEqual([
    {
      state: 'would_create',
      recordId: event.id,
      type: 'tupa.reminder',
      title: 'Check in',
      due: '2027-03-11T08:00:00.000Z',
    },
    { state: 'unavailable', recordId: unknown },
    { state: 'ineligible', reason: 'inactive', recordId: inactive.id },
  ]);
  expect(read).not.toHaveBeenCalledWith(unknown);
  expect(next.replica.pending()).toEqual(pending);
  expect(network).not.toHaveBeenCalled();
  await expect(next.book.simulate(rule.id, saved.revision, [event.id, event.id])).rejects.toThrow(
    'invalid_simulation_selection',
  );
});

it('invalidates an open review after pause and resume on another connection and checks every revision inside approval', async () => {
  const { book, rule, open, replica, event } = setup();
  const saved = book.save(rule, { expectedRevision: null, paused: false });
  const action = book.open(rule.id, saved.revision);
  const result = await action.preview(rule.id, event.id);
  if (result.state !== 'review') throw Error('missing_review');
  const other = open();
  const paused = other.book.setPaused(rule.id, saved.revision, true);
  expect(() => book.open(rule.id, paused.revision)).toThrow('rule_paused');
  expect(() => book.save(rule, { expectedRevision: saved.revision, paused: false })).toThrow(
    'rule_changed',
  );
  const resumed = other.book.setPaused(rule.id, paused.revision, false);
  const approve = {
    action: 'create' as const,
    confirm: true as const,
    fingerprint: result.preview.fingerprint,
  };
  expect(() => action.approve(result.preview, approve)).toThrow('rule_changed');
  expect(replica.status().pending).toBe(1);
  const active = book.open(rule.id, resumed.revision);
  const fresh = await active.preview(rule.id, event.id);
  if (fresh.state !== 'review') throw Error('missing_review');
  active.approve(fresh.preview, { ...approve, fingerprint: fresh.preview.fingerprint });
  expect((await book.simulate(rule.id, resumed.revision, [event.id])).steps).toEqual([
    { state: 'existing', recordId: event.id },
  ]);
  const changed = book.save(
    { ...rule, title: 'New task' },
    { expectedRevision: resumed.revision, paused: false },
  );
  expect((await book.simulate(rule.id, changed.revision, [event.id])).steps[0]?.state).toBe(
    'unavailable',
  );
  expect(replica.status().pending).toBe(2);
});

it('fails closed during a simulation, on mismatched storage, and after sign-out or local revocation', async () => {
  const { book, driver, scope, open, event, rule, current, grant, replica } = setup();
  const saved = book.save(rule, { expectedRevision: null, paused: false });
  const other = open({ ...scope, zoneId: uuid7() });
  expect(other.book.list()).toEqual([]);
  expect(() => new LocalRuleBook(other.driver, replica, scope, current)).toThrow(
    'storage_mismatch',
  );
  const gone = uuid7();
  current.mockImplementation((_id, key) =>
    key === gone ? { ...grant, recordId: key } : undefined,
  );
  const sim = book.simulate(rule.id, saved.revision, [gone]);
  current.mockReturnValue(undefined);
  await expect(sim).rejects.toThrow('review_changed');
  current.mockReturnValue(grant);
  const handle = book.open(rule.id, saved.revision);
  book.close();
  await expect(handle.preview(rule.id, event.id)).rejects.toThrow('rule_book_closed');
  const next = open();
  await revokeReplica(driver, scope, async () => {});
  expect(() => next.book.list()).toThrow('replica_locked');
  expect(() => next.book.setPaused(rule.id, saved.revision, false)).toThrow('replica_locked');
});
