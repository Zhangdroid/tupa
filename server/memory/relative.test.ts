import { expect, it } from 'vite-plus/test';
import { dayFor } from './events';

it('resolves calendar days across DST and local week boundaries', () => {
  const sunday = Date.parse('2026-03-09T05:00:00Z');
  const west = 'America/Los_Angeles';
  expect(dayFor('下周一出发', west, sunday)).toBe('2026-03-09');
  expect(dayFor('Next Monday', west, sunday)).toBe('2026-03-09');
  expect(dayFor('下星期一', 'Asia/Tokyo', sunday)).toBe('2026-03-16');
  expect(dayFor('昨天', 'Asia/Tokyo', sunday)).toBe('2026-03-08');
  expect(dayFor('yesterday', west, sunday)).toBe('2026-03-07');
  expect(dayFor('day after tomorrow', west, sunday)).toBe('2026-03-10');
  expect(dayFor('後天', west, sunday)).toBe('2026-03-10');
  expect(dayFor('day before yesterday', west, sunday)).toBe('2026-03-06');
  expect(dayFor('本週天', west, sunday)).toBe('2026-03-08');
  expect(dayFor('上个星期日', west, sunday)).toBe('2026-03-01');
  expect(dayFor('昨天和明天', west, sunday)).toBeUndefined();
  expect(dayFor('2026-03-08 to 2026-03-09', west, sunday)).toBeUndefined();
  expect(dayFor('2026年3月8日 today', west, sunday)).toBe('2026-03-08');
});
