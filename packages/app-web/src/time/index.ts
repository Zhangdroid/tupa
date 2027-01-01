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
