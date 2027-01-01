import { convert, type RateOf } from '@tupa/app-web/money';
import { addMonths, lastDay, type Limit, type Line, monthOf, sumOf } from './model';

export type Brief =
  /** What is left of the limit, after what is still to come. */
  | { say: 'left'; minor: number; perDay: number; days: number }
  | { say: 'over' | 'under'; minor: number }
  /** Compared with the month before. `apart` when trips or what comes again was left out. */
  | { say: 'less' | 'more'; minor: number; month: string; past: boolean; apart: boolean }
  | { say: 'same'; month: string; past: boolean; apart: boolean }
  | { say: 'count'; count: number }
  | { say: 'nothing' };

/** What everyday life cost. Rent and a trip say nothing about the way someone spends. */
const isEveryday = ({ entry, trip }: Line) => !trip && !entry?.repeat;

export interface Month {
  month: string;
  /** What was spent, and what is known to come before the month is over. */
  spent: Line[];
  coming: Line[];
}
export function monthIn(lines: readonly Line[], month: string, today: string): Month {
  const all = lines.filter(({ day }) => monthOf(day) === month);
  return {
    month,
    spent: all.filter(({ day }) => day <= today),
    // The next one first.
    coming: all.filter(({ day }) => day > today).reverse(),
  };
}

const inOwn = ({ minor, currency }: Limit, own: string, day: string, rateOf: RateOf) => {
  const rate = currency === own ? 1 : rateOf(currency, day);
  return rate === undefined ? undefined : convert(minor, currency, own, rate);
};

/** The month before, up to the same day when this one is not over. */
function lastTime(lines: readonly Line[], month: string, today: string) {
  const isNow = month === monthOf(today);
  const before = addMonths(month, -1);
  const until = isNow ? `${before}-${today.slice(8)}` : lastDay(before);
  return {
    then: lines.filter(({ day }) => monthOf(day) === before && day <= until),
    facts: { month: before, past: !isNow },
  };
}
const difference = (now: number, last: number) => {
  // A difference of one in a hundred is none.
  if (Math.abs(now - last) * 100 <= last) return { say: 'same' as const };
  return { say: now < last ? ('less' as const) : ('more' as const), minor: Math.abs(now - last) };
};

/** Is it a lot for this category? Nothing when there is nothing to compare with. */
export function briefOfKind(
  lines: readonly Line[],
  kind: Line['kind'],
  month: string,
  { today, currency, rateOf }: Sums,
): Brief | undefined {
  const own = lines.filter((line) => line.kind === kind);
  const sum = (some: readonly Line[]) => sumOf(some, currency, rateOf).minor;
  const { then, facts } = lastTime(own, month, today);
  const last = sum(then);
  const now = sum(monthIn(own, month, today).spent);
  return last && now ? { ...difference(now, last), ...facts, apart: false } : undefined;
}

/** The one sentence about a month: is it a lot? */
export function briefOf(
  lines: readonly Line[],
  { month, spent, coming }: Month,
  { today, limit, currency, rateOf }: Sums,
): Brief {
  const isNow = month === monthOf(today);
  const sum = (some: readonly Line[]) => sumOf(some, currency, rateOf).minor;
  const most = limit && inOwn(limit, currency, today, rateOf);
  if (most !== undefined && (spent.length || coming.length || isNow)) {
    const left = most - sum(spent) - sum(coming);
    if (left < 0) return { say: 'over', minor: -left };
    if (!isNow) return { say: 'under', minor: left };
    const days = Number(lastDay(month).slice(8)) - Number(today.slice(8)) + 1;
    return { say: 'left', minor: left, days, perDay: Math.floor(left / days) };
  }
  if (!spent.length) return { say: 'nothing' };
  const { then, facts } = lastTime(lines, month, today);
  const [now, last] = [spent.filter(isEveryday), then.filter(isEveryday)];
  if (!now.length || !last.length) return { say: 'count', count: spent.length };
  const apart = now.length < spent.length || last.length < then.length;
  return { ...difference(sum(now), sum(last)), ...facts, apart };
}

export interface Sums {
  today: string;
  limit?: Limit | undefined;
  currency: string;
  rateOf: RateOf;
}

/** What each of the last months cost, the oldest first. They end with this one, or with an older one that is looked at. */
export function lastMonths(
  lines: readonly Line[],
  month: string,
  { today, currency, rateOf }: Sums,
): { month: string; minor: number }[] {
  if (!lines.length) return [];
  const all = Map.groupBy(
    lines.filter(({ day }) => day <= today),
    ({ day }) => monthOf(day),
  );
  const now = monthOf(today);
  const first = monthOf(lines.at(-1)!.day);
  const end = month < addMonths(now, -11) ? month : now;
  return Array.from({ length: 12 }, (_, i) => addMonths(end, i - 11))
    .filter((one) => one >= first)
    .map((one) => ({ month: one, minor: sumOf(all.get(one) ?? [], currency, rateOf).minor }));
}

/** The last months of one category. While this month runs, the older ones know what it was by this day. */
export function monthsOfKind(
  lines: readonly Line[],
  kind: Line['kind'],
  month: string,
  sums: Sums,
): { month: string; minor: number; then?: number }[] {
  const own = lines.filter((line) => line.kind === kind);
  const now = monthOf(sums.today);
  const months = lastMonths(own, month, sums);
  if (month !== now) return months;
  const early = own.filter(({ day }) => day.slice(8) <= sums.today.slice(8));
  const then = new Map(
    lastMonths(early, month, sums).map(({ month, minor }) => [month, minor] as const),
  );
  return months.map((one) =>
    one.month === now ? one : { ...one, then: then.get(one.month) ?? 0 },
  );
}

/**
 * How much the arch holds when it is full: the limit, or a round number above every month, so that
 * the heaps of two months can be compared.
 */
export function roomOf(
  months: readonly { minor: number }[],
  coming: number,
  { today, limit, currency, rateOf }: Sums,
) {
  const most = limit && inOwn(limit, currency, today, rateOf);
  // What is still to come belongs to this month, which is the last one.
  return (
    most ||
    roundUp(Math.max(...months.map(({ minor }) => minor), (months.at(-1)?.minor ?? 0) + coming))
  );
}
/** 1, 2 or 5 with zeros, and at least as much. */
export function roundUp(minor: number) {
  if (minor <= 0) return 10_000;
  const unit = 10 ** Math.floor(Math.log10(minor));
  return unit * ([1, 2, 5, 10].find((times) => times * unit >= minor) ?? 10);
}
