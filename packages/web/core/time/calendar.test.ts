import { expect, it } from 'vite-plus/test';
import {
  addMonths,
  dateSpan,
  greetingPeriod,
  isDay,
  lastDay,
  monthDay,
  nextEvent,
  upcomingDetail,
} from './index';

it('rejects impossible dates but keeps the anchor across short months', () => {
  expect(isDay('1900-02-29')).toBe(false);
  expect(isDay('2000-02-29')).toBe(true);
  expect(isDay('2026-04-31')).toBe(false);
  expect(isDay('2026-00-01')).toBe(false);
  expect(lastDay('2024-02')).toBe('2024-02-29');
  expect(monthDay('2025-01', 31, 1)).toBe('2025-02-28');
  expect(monthDay('2025-01', 31, 2)).toBe('2025-03-31');
  expect(addMonths('2025-01', -1)).toBe('2024-12');
  expect(() => monthDay('2025-01', 32)).toThrow('invalid_date');
});

it('uses inclusive local days across leap years, DST and missing dates', () => {
  expect(dateSpan('2024-02-28', '2024-03-01', '2024-02-29')).toEqual({
    kind: 'now',
    day: 2,
    of: 3,
  });
  expect(dateSpan('2026-03-07', '2026-03-09', '2026-03-09')).toEqual({
    kind: 'now',
    day: 3,
    of: 3,
  });
  expect(dateSpan('2027-01-01', undefined, '2026-12-30')).toEqual({ kind: 'upcoming', days: 2 });
  expect(dateSpan('2027-01-01', undefined, '2027-01-02')).toEqual({ kind: 'past' });
  expect(dateSpan('2026-02-29', undefined, '2026-02-28')).toEqual({ kind: 'undated' });
  expect(dateSpan('2027-01-02', '2027-01-01', '2027-01-01')).toEqual({ kind: 'undated' });
});

it('keeps a flight through landing, skips stays after check-in and ranks upcoming details', () => {
  const now = new Date('2027-04-01T10:00:00Z');
  const start = '2027-04-01T08:00:00Z';
  expect(nextEvent(false, false, start, now.toISOString(), now)).toBe(true);
  expect(nextEvent(false, true, start, now.toISOString(), now)).toBe(false);
  expect(nextEvent(true, false, now.toISOString(), undefined, now)).toBe(false);
  expect([4, 5, 12, 17, 22].map(greetingPeriod)).toEqual([
    'night',
    'morning',
    'afternoon',
    'evening',
    'night',
  ]);
  expect(upcomingDetail(2, true, true, 60, true)).toBe('flight');
  expect(upcomingDetail(3, true, true, 60, true)).toBe('arrival');
  expect(upcomingDetail(3, true, false, -60, true)).toBe('offset');
  expect(upcomingDetail(3, true, false, 0, true)).toBe('stay');
});
