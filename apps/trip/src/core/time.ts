import { localDay } from '@tupa/schemas/trip';
import { addDays } from '@tupa/schemas/wall-time';

export { addDays, localClock, toInstant } from '@tupa/schemas/wall-time';

const DAY = 86_400_000;

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY);

export function dayRange(from: string, to: string) {
  return Array.from({ length: Math.max(0, daysBetween(from, to)) + 1 }, (_, i) => addDays(from, i));
}

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const today = (timeZone: string, now = new Date()) => localDay(now.toISOString(), timeZone);
