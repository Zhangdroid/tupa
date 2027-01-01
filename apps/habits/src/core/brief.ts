import { addDays } from '@tupa/app-web/time';
import { dayOf, isDue, type Day, type House } from './model';

/** The first sentence: how today stands. */
export type Brief =
  | { say: 'open'; count: number }
  | { say: 'allDone'; count: number }
  | { say: 'free' }
  | { say: 'resting' };

/** The second one: something true and worth knowing now. */
export type Notice =
  | { say: 'trip'; title: string }
  | { say: 'week'; done: number; of: number }
  | { say: 'first' };

/** So many windows has the house. */
export const windows = 7;
export const lastDays = (now: string) =>
  Array.from({ length: windows }, (_, at) => addDays(now, at + 1 - windows));

export function briefOf(
  house: House,
  today: Day,
  now: string,
  weekStart: number,
): { brief: Brief; notice?: Notice } {
  const open = today.rows.filter((habit) => isDue(habit, now, now, weekStart));
  const brief: Brief = open.length
    ? { say: 'open', count: open.length }
    : today.resting.length === house.habits.length
      ? { say: 'resting' }
      : today.done
        ? { say: 'allDone', count: today.done }
        : { say: 'free' };
  if (today.trip && !today.trip.counts)
    return { brief, notice: { say: 'trip', title: today.trip.title } };
  const all = lastDays(now).map((day) => dayOf(house, day, now, weekStart));
  const past = all.filter(({ trip }) => !trip || trip.counts);
  const of = past.reduce((sum, { of }) => sum + of, 0);
  const done = past.reduce((sum, { done }) => sum + done, 0);
  const isNew = house.habits.every(({ from }) => from === now);
  if (isNew) return { brief, ...(open.length && { notice: { say: 'first' as const } }) };
  // Today is not over, so what is left of it is not held against anyone.
  return {
    brief,
    ...(of - open.length > 0 && { notice: { say: 'week', done, of: of - open.length } }),
  };
}
