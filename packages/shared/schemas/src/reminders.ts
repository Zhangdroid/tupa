import { z } from 'zod';
import { day, formatter, resolve } from './wall-time';
import type { CloudRecord, Payload } from './index';

const instant = z.iso.datetime({ offset: true });
export const reminderState = z.strictObject({
  state: z.enum(['scheduled', 'completed', 'cancelled']),
  originalDue: instant,
  seriesId: z.uuidv7(),
  occurrence: z.int().min(0).max(127),
});
const input = z.strictObject({
  seriesId: z.uuidv7(),
  title: z.string().trim().min(1).max(1024),
  timeZone: z.string(),
  localStart: z.iso
    .datetime({ local: true, precision: 0 })
    .refine((s) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(s)),
  repeat: z
    .strictObject({
      frequency: z.enum(['daily', 'weekly']),
      interval: z.int().min(1).max(365),
      count: z.int().min(1).max(128),
    })
    .optional(),
});
export type ReminderPlan = z.input<typeof input>;

// Materialize once. Independent records keep snooze and completion local to an occurrence.
export function planReminders(plan: ReminderPlan) {
  const { title, seriesId, timeZone, localStart, repeat } = input.parse(plan);
  const zone = formatter(timeZone);
  const wall = Date.parse(localStart + 'Z');
  const step = repeat ? day * repeat.interval * (repeat.frequency === 'weekly' ? 7 : 1) : 0;
  return Array.from({ length: repeat?.count ?? 1 }, (_, occurrence) => {
    const due = instant.parse(new Date(resolve(wall + step * occurrence, zone)).toISOString());
    return {
      type: 'tupa.reminder' as const,
      source: 'reminder:v1:' + seriesId + ':' + occurrence,
      payload: {
        title,
        due,
        timeZone,
        reminderV1: { seriesId, occurrence, originalDue: due, state: 'scheduled' as const },
      },
    };
  });
}

export function reminderChange(
  payload: Payload,
  action: 'completed' | 'cancelled' | { snoozeUntil: string },
): Payload {
  const current = reminderState.parse(payload.reminderV1);
  if (current.state !== 'scheduled') throw Error('reminder_closed');
  if (typeof action === 'string')
    return { reminderV1: reminderState.parse({ ...current, state: action }) };
  const due = instant.parse(action.snoozeUntil);
  if (Date.parse(due) <= Date.parse(instant.parse(payload.due))) throw Error('invalid_snooze');
  return { due };
}

// Current authorized snapshot only. Read after applying pending local edits.
export function dueReminders(records: readonly CloudRecord[], now = Date.now()) {
  if (!Number.isFinite(now)) throw Error('invalid_time');
  return records
    .filter((r) => {
      if (r.type !== 'tupa.reminder' || r.deleted) return false;
      const state = r.payload.reminderV1;
      if (state !== undefined && reminderState.parse(state).state !== 'scheduled') return false;
      return (
        r.payload.status !== 'cancelled' &&
        r.payload.status !== 'completed' &&
        Date.parse(instant.parse(r.payload.due)) <= now
      );
    })
    .sort(
      (a, b) =>
        Date.parse(instant.parse(a.payload.due)) - Date.parse(instant.parse(b.payload.due)) ||
        a.id.localeCompare(b.id),
    );
}
