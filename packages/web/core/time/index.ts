import { core } from '@tupa/sdk/core';
import { localDay } from '@tupa/schemas/trip';
import { addDays } from '@tupa/schemas/wall-time';

export { addDays, localClock, toInstant } from '@tupa/schemas/wall-time';

// A day is text, such as 2026-12-21. It has no time zone, so it means the same on every device.
const DAY = 86_400_000;

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** Every day from the first to the last, both included. */
export function dayRange(from: string, to: string) {
  return Array.from({ length: Math.max(0, daysBetween(from, to)) + 1 }, (_, i) => addDays(from, i));
}

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The day it is now in this time zone. */
export const today = (timeZone = deviceZone(), now = new Date()) =>
  localDay(now.toISOString(), timeZone);

/** A typed day must exist. A recurrence instead keeps its original day as an anchor. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const day = Number(value.slice(8));
  const result = core().tupa_date(Number(value.slice(0, 4)), Number(value.slice(5, 7)), day, 0);
  return result !== 0 && result % 100 === day;
}

export function monthDay(month: string, anchor: number, offset = 0) {
  if (
    !/^\d{4}-\d\d$/.test(month) ||
    !Number.isInteger(anchor) ||
    anchor < 1 ||
    anchor > 31 ||
    !Number.isInteger(offset) ||
    Math.abs(offset) >= 120000
  )
    throw RangeError('invalid_date');
  const result = core().tupa_date(
    Number(month.slice(0, 4)),
    Number(month.slice(5)),
    anchor,
    offset,
  );
  if (!result) throw RangeError('invalid_date');
  const digits = String(result).padStart(8, '0');
  return digits.slice(0, 4) + '-' + digits.slice(4, 6) + '-' + digits.slice(6);
}

export const addMonths = (month: string, count: number) => monthDay(month, 1, count).slice(0, 7);
export const lastDay = (month: string) => monthDay(month, 31);

const civil = (date: string | undefined) =>
  date === undefined ? 0 : /^\d{4}-\d{2}-\d{2}$/.test(date) ? Number(date.replaceAll('-', '')) : -1;

/** Interpret civil dates after the caller has resolved the local time zone. */
export function dateSpan(start: string | undefined, end: string | undefined, now: string) {
  const value = core().tupa_span(civil(start), civil(end), civil(now));
  if (value === 0n) return { kind: 'undated' } as const;
  if (value === 1n) return { kind: 'past' } as const;
  if (value < 0n) return { kind: 'upcoming', days: Number(-value) } as const;
  return { kind: 'now', day: Number(value >> 32n), of: Number(value & 0xffffffffn) } as const;
}

export function nextEvent(
  anytime: boolean,
  stay: boolean,
  start: string,
  end: string | undefined,
  now: Date,
) {
  const order = (instant: string) => Math.sign(Date.parse(instant) - now.getTime());
  return core().tupa_next(Number(anytime), Number(stay), order(start), end ? order(end) : 2) === 1;
}

export function scheduleGap(deltaMs: number, flight: boolean, stay: boolean) {
  const seconds = Math.max(-2147483648, Math.min(2147483647, Math.floor(deltaMs / 1000)));
  const gap = core().tupa_gap(seconds, Number(flight), Number(stay));
  return { free: gap >> 1, clash: Boolean(gap & 1) };
}

export const scheduleAllowance = (transit: boolean, stay: boolean, hasEnd: boolean) =>
  core().tupa_allowance(Number(transit), Number(stay), Number(hasEnd));

export function eveningClock(end: string, now?: string) {
  const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const start = core().tupa_evening(minutes(end), now ? minutes(now) : 0);
  if (start < 0) return undefined;
  return [Math.floor(start / 60), start % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export function walkingMinutes(kilometers: number) {
  if (!Number.isFinite(kilometers) || kilometers < 0) return undefined;
  const result = core().tupa_walk(Math.min(2147483647, Math.round(kilometers * 100000)));
  return result < 0 ? undefined : result;
}

export const greetingPeriod = (hour: number) =>
  ['night', 'morning', 'afternoon', 'evening'][core().tupa_greeting(hour)]!;

export function upcomingDetail(
  days: number,
  timedFlight: boolean,
  weather: boolean,
  offset: number,
  stay: boolean,
) {
  return (['none', 'flight', 'arrival', 'offset', 'stay'] as const)[
    core().tupa_preview(days, Number(timedFlight), Number(weather), offset, Number(stay))
  ]!;
}
