import { expect, it } from 'vite-plus/test';
import { planReminders, reminderChange, dueReminders } from './reminders';
import type { CloudRecord } from './index';
const plan = {
  seriesId: '01900000-0000-7000-8000-000000000001',
  title: 'Read',
  timeZone: 'America/New_York',
  localStart: '2026-03-01T09:00:00',
  repeat: { frequency: 'weekly' as const, interval: 1, count: 3 },
};

it('materializes stable local times across DST and rejects missing or repeated hours', () => {
  const items = planReminders(plan);
  expect(items.map((i) => i.payload.due)).toEqual([
    '2026-03-01T14:00:00.000Z',
    '2026-03-08T13:00:00.000Z',
    '2026-03-15T13:00:00.000Z',
  ]);
  expect(planReminders(plan)).toEqual(items);
  expect(new Set(items.map((i) => i.source)).size).toBe(3);
  expect(() => planReminders({ ...plan, localStart: '2026-03-01T02:30:00' })).toThrow(
    'nonexistent_calendar_time',
  );
  expect(() => planReminders({ ...plan, localStart: '2026-11-01T01:30:00' })).toThrow(
    'ambiguous_calendar_time',
  );
  expect(() => planReminders({ ...plan, localStart: '2026-03-01T09:00:00Z' })).toThrow();
});
it('isolates snoozes and closed occurrences, and preserves legacy reminders', () => {
  const [a, b] = planReminders(plan);
  const current = a!.payload;
  const change = reminderChange(current, { snoozeUntil: '2026-03-12T13:00:00Z' });
  const snoozed = { ...current, ...change };
  const completed = { ...snoozed, ...reminderChange(snoozed, 'completed') };
  expect(() => reminderChange(completed, 'cancelled')).toThrow('reminder_closed');
  expect(() => reminderChange(snoozed, { snoozeUntil: current.due })).toThrow('invalid_snooze');
  const base = {
    zoneId: plan.seriesId,
    schemaVersion: 1 as const,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '1718712000000-000000-' + plan.seriesId,
    updatedBy: 'fixture',
    clocks: {},
    deleted: false,
  };
  const rows: CloudRecord[] = [
    { ...a!, payload: completed },
    { ...a!, payload: snoozed },
    { ...a!, deleted: true },
    b!,
    { type: 'tupa.reminder', payload: { due: current.due, title: 'Legacy' } },
  ].map((row, n) => ({
    ...base,
    ...row,
    id: '01900000-0000-7000-8000-' + String(n).padStart(12, '0'),
  }));
  expect(dueReminders(rows, Date.parse(b!.payload.due))).toEqual([rows[4], rows[3]]);
});
