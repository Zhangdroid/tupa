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
