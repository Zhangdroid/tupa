// Calendar dates and wall-clock times as plain strings. An itinerary describes
// local times at places, so we never convert to instants here.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/;

/** A calendar date, `YYYY-MM-DD`. */
export type LocalDate = string;
/** A wall-clock date and time, `YYYY-MM-DDTHH:MM`. */
export type LocalDateTime = string;

export function isLocalDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Normalizes a moment written by a person or a model to `YYYY-MM-DD` or
 * `YYYY-MM-DDTHH:MM`. Accepts a space instead of `T` and drops seconds. A bare
 * time (`HH:MM`) needs `onDate`. Returns `undefined` for anything else,
 * including strings with a UTC offset: itineraries use local time plus an IANA
 * time zone.
 */
export function normalizeMoment(value: string, onDate?: LocalDate): string | undefined {
  const text = value.trim();
  if (isLocalDate(text)) return text;
  const dateTime = DATE_TIME.exec(text);
  if (dateTime) {
    const [, date, hh, mm] = dateTime as unknown as [string, string, string, string];
    return isLocalDate(date) ? `${date}T${hh}:${mm}` : undefined;
  }
  const time = TIME.exec(text);
  if (time && onDate !== undefined) return `${onDate}T${time[1]}:${time[2]}`;
  return undefined;
}

/** The date part of a normalized moment. */
export function dateOf(moment: string): LocalDate {
  return moment.slice(0, 10);
}

/** The `HH:MM` part of a normalized moment, if it has one. */
export function timeOf(moment: string): string | undefined {
  return moment.length > 10 ? moment.slice(11, 16) : undefined;
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / 86_400_000);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return new Date(Date.parse(`${date}T00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const zoneCache = new Map<string, boolean>();

/**
 * Whether `zone` is an IANA time zone this runtime knows. Runtimes without
 * time zone data accept any well-formed name.
 */
export function isTimeZone(zone: string): boolean {
  if (!/^(?:[A-Za-z][A-Za-z0-9_+-]*)(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) return false;
  const cached = zoneCache.get(zone);
  if (cached !== undefined) return cached;
  let valid: boolean;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    valid = true;
  } catch (error) {
    valid = !(error instanceof RangeError);
  }
  zoneCache.set(zone, valid);
  return valid;
}
