import { localDay } from '@tupa/schemas/trip';
import { formatter, resolve } from '@tupa/schemas/wall-time';

const DAY = 86_400_000;

/** Calendar days are plain `YYYY-MM-DD` strings. They have no time zone. */
export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day) + count * DAY).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);

export function dayRange(from: string, to: string) {
  return Array.from({ length: Math.max(0, daysBetween(from, to)) + 1 }, (_, i) => addDays(from, i));
}

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const today = (timeZone: string, now = new Date()) => localDay(now.toISOString(), timeZone);

export function localClock(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(instant));
}

/**
 * The instant a wall clock in `timeZone` shows this day and time. When clocks go forward, a time
 * that never happens moves to the first one that does. When they go back, the earlier one is used.
 */
export function toInstant(day: string, clock: string, timeZone: string) {
  const wall = Date.parse(`${day}T${clock}:00Z`);
  if (!Number.isFinite(wall)) throw Error('invalid_time');
  const format = formatter(timeZone);
  for (let shift = 0; shift <= 180; shift += 15) {
    try {
      return new Date(resolve(wall + shift * 60_000, format)).toISOString();
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (error.message === 'ambiguous_calendar_time') return earlier(wall, timeZone);
      if (error.message !== 'nonexistent_calendar_time') throw error;
    }
  }
  throw Error('invalid_time');
}

function earlier(wall: number, timeZone: string) {
  const day = new Date(wall).toISOString().slice(0, 10);
  const clock = new Date(wall).toISOString().slice(11, 16);
  // Offsets run from UTC-12 to UTC+14, so the earliest match is the first one in this window.
  for (let at = wall - 14 * 3_600_000; at <= wall + 12 * 3_600_000; at += 15 * 60_000) {
    const instant = new Date(at).toISOString();
    if (localDay(instant, timeZone) === day && localClock(instant, timeZone) === clock)
      return instant;
  }
  throw Error('invalid_time');
}
