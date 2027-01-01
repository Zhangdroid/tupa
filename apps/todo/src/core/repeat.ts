import { addDays, daysBetween } from '@tupa/app-web/time';

/** How something comes again. `from` is the day that it is counted from. */
export interface Repeat {
  unit: 'day' | 'week' | 'month' | 'year';
  every: number;
  /** With weeks: which days, where 0 is Sunday. Without them it is the weekday of `from`. */
  days?: number[];
  from?: string;
}

export const weekdayOf = (day: string) => new Date(day).getUTCDay();

/** The first time after this day. The 31st becomes the last day of a shorter month, and comes back. */
export function nextTime(repeat: Repeat, after: string): string {
  const { unit, every, days, from = after } = repeat;
  if (unit === 'day') {
    const passed = Math.max(0, Math.floor(daysBetween(from, after) / every) + 1);
    return addDays(from, passed * every);
  }
  if (unit === 'week') {
    const wanted = days?.length ? days : [weekdayOf(from)];
    // Weeks begin on Monday, so that every other week keeps its Saturday and Sunday together.
    const monday = addDays(from, -((weekdayOf(from) + 6) % 7));
    for (let day = after < from ? from : addDays(after, 1); ; day = addDays(day, 1))
      if (wanted.includes(weekdayOf(day)) && Math.floor(daysBetween(monday, day) / 7) % every === 0)
        return day;
  }
  const step = unit === 'year' ? every * 12 : every;
  const [year, month, date] = from.split('-').map(Number) as [number, number, number];
  for (let at = 0; ; at += step) {
    const last = new Date(Date.UTC(year, month + at, 0)).getUTCDate();
    const day = new Date(Date.UTC(year, month - 1 + at, Math.min(date, last)))
      .toISOString()
      .slice(0, 10);
    if (day > after) return day;
  }
}

const isWhole = (value: unknown, from: number, to: number): value is number =>
  Number.isInteger(value) && (value as number) >= from && (value as number) <= to;

/** A record can come from a newer version or an assistant, so nothing is taken for granted. */
export function readRepeat(value: unknown): Repeat | undefined {
  const { unit, every = 1, days, from } = (value ?? {}) as Partial<Repeat>;
  if (!unit || !['day', 'week', 'month', 'year'].includes(unit) || !isWhole(every, 1, 999))
    return undefined;
  const some = Array.isArray(days) ? days.filter((day) => isWhole(day, 0, 6)) : [];
  return {
    ...{ unit, every },
    ...(some.length && { days: some }),
    ...(typeof from === 'string' && /^\d{4}-\d\d-\d\d$/.test(from) && { from }),
  };
}
