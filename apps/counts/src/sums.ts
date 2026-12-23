import type { Row } from './store';

export type Period = 'day' | 'week' | 'month';
const DAYS = { day: 1, week: 7, month: 30 };

/** The first hour of a period, which begins at midnight where the owner is. */
export const startOf = (period: Period, now = new Date()) =>
  Math.floor(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - DAYS[period] + 1).getTime() /
      3_600_000,
  );

/** How often each value of one column was pressed, the most first. */
export const sumBy = (rows: Row[], of: (row: Row) => string) => {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(of(row), (sums.get(of(row)) ?? 0) + row.count);
  return [...sums].toSorted(([a, x], [b, y]) => y - x || a.localeCompare(b));
};
export const total = (rows: Row[]) => rows.reduce((sum, { count }) => sum + count, 0);
