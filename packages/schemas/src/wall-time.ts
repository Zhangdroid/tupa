import { dateFormat } from './formats';
import { localDay } from './trip';

const hour = 3_600_000;
export const day = 24 * hour;

export function formatter(timeZone: string) {
  if (timeZone.length > 100 || !/^(?:UTC|GMT|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone))
    throw Error('invalid_calendar_timezone');
  try {
    return dateFormat('en-US-u-ca-iso8601-nu-latn', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    throw Error('invalid_calendar_timezone');
  }
}

function localWall(format: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(
    format.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  const year = parts.year!.padStart(4, '0');
  return Date.parse(
    `${year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`,
  );
}

// Probe both sides of a possible transition. Only accept an instant that renders
// back to the exact requested wall time. Offsets may have fractional hours.
export function resolve(wall: number, format?: Intl.DateTimeFormat) {
  if (!format) return wall;
  const offsets = new Set<number>();
  for (let t = wall - day; t <= wall + day; t += 6 * hour) offsets.add(localWall(format, t) - t);
  const matches = [...offsets]
    .map((offset) => wall - offset)
    .filter((t) => Number.isFinite(t) && localWall(format, t) === wall);
  if (!matches.length) throw Error('nonexistent_calendar_time');
  if (matches.length > 1) throw Error('ambiguous_calendar_time');
  return matches[0]!;
}

/** Calendar days are plain `YYYY-MM-DD` strings. They have no time zone. */
export const addDays = (date: string, count: number) =>
  new Date(Date.parse(date) + count * day).toISOString().slice(0, 10);

export function localClock(instant: string, timeZone: string) {
  return dateFormat('en-GB', {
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
export function toInstant(date: string, clock: string, timeZone: string) {
  const wall = Date.parse(`${date}T${clock}:00Z`);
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
  const date = new Date(wall).toISOString().slice(0, 10);
  const clock = new Date(wall).toISOString().slice(11, 16);
  // Offsets run from UTC-12 to UTC+14, so the earliest match is the first one in this window.
  for (let at = wall - 14 * 3_600_000; at <= wall + 12 * 3_600_000; at += 15 * 60_000) {
    const instant = new Date(at).toISOString();
    if (localDay(instant, timeZone) === date && localClock(instant, timeZone) === clock)
      return instant;
  }
  throw Error('invalid_time');
}
