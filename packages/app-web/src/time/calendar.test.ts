import { expect, it } from 'vite-plus/test';
import { addMonths, isDay, lastDay, monthDay } from './index';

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
