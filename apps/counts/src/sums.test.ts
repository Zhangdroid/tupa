import { expect, test } from 'vite-plus/test';
import type { Row } from './store';
import { startOf, sumBy } from './sums';

test('a period begins at midnight and holds today', () => {
  const now = new Date(2026, 11, 23, 15, 30);
  const hours = (date: Date) => date.getTime() / 3_600_000;
  expect(startOf('day', now)).toBe(hours(new Date(2026, 11, 23)));
  expect(startOf('week', now)).toBe(hours(new Date(2026, 11, 17)));
});

test('sums by one column, the most first', () => {
  const row = { hour: 1, site: 'tupa.one', page: '/', lang: 'en' };
  const rows: Row[] = [
    { ...row, name: 'demo', source: 'news', count: 2 },
    { ...row, name: 'demo', source: 'forum', count: 3 },
    { ...row, name: 'github', source: 'news', count: 9 },
  ];
  expect(sumBy(rows, ({ name }) => name)).toEqual([
    ['github', 9],
    ['demo', 5],
  ]);
});
