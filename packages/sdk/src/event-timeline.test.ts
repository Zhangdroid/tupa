/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { icsConnector } from './connector';
import { OfflineReplica, previewEventTimeline, sqliteDriver } from './offline';
import { revokeReplica } from './revocation';
import { uuid7 } from './uuid';

const dbs: DatabaseSync[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
function setup() {
  const db = new DatabaseSync(':memory:');
  dbs.push(db);
  const driver = sqliteDriver(db);
  const profile = { origin: 'https://example.test', accountId: 'owner' };
  const network = vi.fn(async () => {
    throw Error('unexpected_network');
  });
  function open(zoneId = uuid7(), grantId?: string) {
    const scope = { ...profile, zoneId, ...(grantId ? { grantId } : {}) };
    return { zoneId, replica: new OfflineReplica(driver, scope, { push: network, pull: network }) };
  }
  const left = open(),
    right = open();
  const selection = {
    ...profile,
    zones: [left, right],
    timeZone: 'America/New_York',
    fromDay: '2026-11-01',
    toDay: '2026-11-02',
  };
  return { driver, left, right, open, selection, network };
}

it('matches the same occurrence across offsets without combining repeated wall times, titles, or other zones', () => {
  const { driver, left, right, open, selection, network } = setup();
  const base = { title: 'Call', eventUid: 'event-1', start: '2026-11-01T01:30:00-04:00' };
  const a = left.replica.create('tupa.event', base);
  const b = right.replica.create('tupa.event', { ...base, start: '2026-11-01T05:30:00.000Z' });
  right.replica.create('tupa.event', { ...base, start: '2026-11-01T01:30:00-05:00' });
  left.replica.create('tupa.event', { ...base, start: '2026-11-01T05:30:00.0001Z' });
  right.replica.create('tupa.event', { ...base, eventUid: 'other' });
  right.replica.create('tupa.event', { title: 'Call', start: base.start });
  open().replica.create('tupa.event', { ...base, title: 'unselected' });
  left.replica.create('tupa.event', { ...base, title: 'yesterday', start: '2026-11-01T03:59:59Z' });
  left.replica.create('tupa.event', { ...base, title: 'tomorrow', start: '2026-11-02T05:00:00Z' });
  const pending = left.replica.pending();
  const view = previewEventTimeline(driver, selection);
  expect(view.entries).toHaveLength(6);
  expect(
    view.entries.every((row) => row.localTime === '01:30:00' && row.localDay === '2026-11-01'),
  ).toBe(true);
  expect(view.entries.at(-1)?.start).toBe('2026-11-01T06:30:00.000Z');
  expect(view.candidates).toHaveLength(1);
  expect(view.candidates[0]?.reason).toBe('same_schedule');
  expect(view.candidates[0]?.members.map((row) => row.id).sort()).toEqual([a.id, b.id].sort());
  expect(previewEventTimeline(driver, { ...selection, zones: [right, left] })).toEqual(view);
  expect(previewEventTimeline(driver, { ...selection, zones: [left] }).candidates).toEqual([]);
  expect(left.replica.pending()).toEqual(pending);
  expect(network).not.toHaveBeenCalled();
});

it('surfaces conflicting cancellation states, never drops a row, and excludes tombstones across pages', () => {
  const { driver, left, right, selection } = setup();
  const base = { title: 'Scheduled', eventUid: 'meeting', start: '2026-11-01T19:30:00Z' };
  for (let i = 1; i <= 16; i++)
    left.replica.create('tupa.event', { ...base, eventUid: 'other-' + i });
  const a = left.replica.create('tupa.event', base);
  right.replica.create('tupa.event', { ...base, status: 'CANCELLED' });
  const preview = () => previewEventTimeline(driver, selection);
  expect(preview().candidates).toMatchObject([{ reason: 'different_details' }]);
  const extra = left.replica.create('tupa.event', base);
  expect(preview().candidates).toMatchObject([{ reason: 'multiple_in_zone' }]);
  expect(preview().entries).toHaveLength(19);
  left.replica.delete(extra.id);
  left.replica.delete(a.id);
  expect(preview().candidates).toEqual([]);
  expect(preview().entries).toHaveLength(17);
  expect(left.replica.status().pending).toBe(20);
});

it('rejects partial or unauthorized snapshots, then permits a narrower valid selection', async () => {
  const { driver, selection, left, right, open } = setup();
  const base = { title: 'Plan', start: '2026-11-01T19:30:00Z' };
  for (const zone of selection.zones) zone.replica.create('tupa.event', base);
  const preview = (extra: Partial<typeof selection> & { maxEvents?: number }) =>
    previewEventTimeline(driver, { ...selection, ...extra });
  expect(() => preview({ zones: [] })).toThrow('invalid_timeline_selection');
  expect(() => preview({ zones: [left, left] })).toThrow('invalid_timeline_selection');
  expect(() => preview({ maxEvents: 1 })).toThrow('timeline_budget_exceeded');
  expect(() => preview({ fromDay: '2026-10-32' })).toThrow('invalid_timeline_day');
  expect(() => preview({ timeZone: 'Invalid/Time' })).toThrow('invalid_calendar_timezone');
  expect(() => preview({ accountId: 'another' })).toThrow('scope_mismatch');
  expect(() => preview({ zones: [open(uuid7(), 'guest')] })).toThrow('scope_mismatch');
  expect(() => preview({ zones: [setup().left] })).toThrow('storage_mismatch');
  await revokeReplica(driver, { ...selection, zoneId: left.zoneId }, async () => {});
  expect(() => preview({})).toThrow('replica_locked');
  expect(preview({ zones: [right] }).entries).toHaveLength(1);
});

const read = (start: string, rule: string, ...extra: string[]) =>
  icsConnector(async () =>
    [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:lesson',
      'SUMMARY:Lesson',
      'DTSTART;TZID=America/New_York:' + start,
      'RRULE:FREQ=WEEKLY;' + rule,
      ...extra,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
  ).read();

it('resolves selected weekdays in the original timezone, with Monday-based intervals and stable occurrence keys', async () => {
  const start = '20260304T090000';
  const rule = 'BYDAY=FR,MO,WE;COUNT=5;INTERVAL=2';
  const result = await read(start, rule);
  expect(result.map((row) => row.payload.start)).toEqual([
    '2026-03-04T14:00:00.000Z',
    '2026-03-06T14:00:00.000Z',
    '2026-03-16T13:00:00.000Z',
    '2026-03-18T13:00:00.000Z',
    '2026-03-20T13:00:00.000Z',
  ]);
  expect(result[2]?.key).toBe('tupa-occurrence:v1:2026-03-16:lesson');
  expect(result[2]?.payload).not.toHaveProperty('occurrenceDay');
  const reordered = await read(start, rule.replace('FR,MO,WE', 'MO,WE,FR'));
  expect(reordered).toEqual(result);
  const excluded = await read(start, rule, 'EXDATE;TZID=America/New_York:20260316T090000');
  expect(excluded.map((row) => row.key)).toEqual(
    result.filter((_, i) => i !== 2).map((row) => row.key),
  );
  const added = await read(start, rule.replace('MO,WE', 'MO,TU,WE'));
  expect(added[4]?.key).toBe(result[3]?.key);
});

it('rejects contradictory weekday rules and fails the complete series on a DST gap or fold', async () => {
  for (const days of ['1MO', 'WE,WE', 'WE,XX', 'FR', 'WE,', 'WE,,MO'])
    await expect(read('20260304T090000', 'COUNT=3;BYDAY=' + days)).rejects.toThrow(
      'unsupported_calendar_recurrence',
    );
  await expect(read('20260306T023000', 'COUNT=2;BYDAY=FR,SU')).rejects.toThrow(
    'nonexistent_calendar_time',
  );
  await expect(read('20261030T013000', 'COUNT=2;BYDAY=FR,SU')).rejects.toThrow(
    'ambiguous_calendar_time',
  );
});
