import { expect, test } from 'vite-plus/test';
import { dateFormat, numberFormat } from './formats';

test('makes each format once, and another one for other options', () => {
  const day = dateFormat('en', { timeZone: 'Asia/Tokyo', day: 'numeric' });
  expect(dateFormat('en', { timeZone: 'Asia/Tokyo', day: 'numeric' })).toBe(day);
  expect(dateFormat('en', { timeZone: 'UTC', day: 'numeric' })).not.toBe(day);
  expect(day.format(new Date('2026-12-21T20:00:00Z'))).toBe('22');
  const yen = numberFormat('en', { style: 'currency', currency: 'JPY' });
  expect(numberFormat('en', { style: 'currency', currency: 'JPY' })).toBe(yen);
  expect(yen.format(1280)).toBe('¥1,280');
});

test('a wrong time zone fails every time and is never kept', () => {
  for (let i = 0; i < 2; i++)
    expect(() => dateFormat('en', { timeZone: 'Nowhere/Land' })).toThrow(RangeError);
});
