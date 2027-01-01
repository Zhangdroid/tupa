import type { CloudRecord } from '@tupa/schemas';
import type { Purchase } from '@tupa/schemas/finance';
import type { JoinedZones } from '@tupa/schemas/members';
import { localAppDeclaration } from '@tupa/schemas/apps';
import { convert, fractionDigits, type RateOf } from '@tupa/app-web/money';
import {
  dateSpan,
  isDay,
  addMonths,
  lastDay,
  monthDay as dateOfMonth,
  addDays,
} from '@tupa/app-web/time';
import declared from '../../shared/types.json';

export const entryType = 'app.money.entry';
export const limitType = 'app.money.limit';
export const tripType = 'tupa.trip';
/** Which fields mean something to search and to an assistant. */
export const { types } = localAppDeclaration('money', declared);

export const kinds = [
  ...(['groceries', 'food', 'home', 'transport', 'shopping'] as const),
  ...(['health', 'fun', 'plans', 'gifts', 'other'] as const),
] as const;
export type Kind = (typeof kinds)[number];
export const repeats = ['week', 'month', 'year'] as const;
export type Repeat = (typeof repeats)[number];

export interface Receipt {
  assetId: string;
  mime: string;
}
/** What someone wrote down. One that comes again is a single entry. */
export interface Entry {
  id: string;
  zoneId: string;
  title: string;
  /** What was paid, in the smallest unit of the currency. */
  minor: number;
  /** What came back of it. */
  back: number;
  currency: string;
  day: string;
  kind: Kind;
  repeat?: Repeat;
  /** The last day on which it may come again. */
  until?: string;
  /** The days on which it did not come, or came with another amount as an entry of its own. */
  except: string[];
  /** The day of the month that is meant, such as 31, when it began in a shorter month. */
  monthDay?: number;
  /** A photo or a PDF of the receipt. */
  receipt?: Receipt;
  sample: boolean;
}
/** The part of a shared expense in Trip that this person owes. */
export interface TripPart {
  /** The record of the trip, which its address in Trip names. */
  tripId: string;
  tripTitle: string;
  total: number;
  /** Who paid. Nothing when it was the person who reads. */
  payer?: string;
  people: number;
}
/** One time that money was spent. */
export interface Line {
  key: string;
  day: string;
  title: string;
  kind: Kind | 'trip';
  /** What counts, after what came back. */
  minor: number;
  currency: string;
  entry?: Entry;
  trip?: TripPart;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const number = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0);
const isCurrency = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z]{3}$/.test(value);

/** An amount is kept as people write it, such as 4.5, so that an assistant and an export read it. */
const toMinor = (amount: unknown, currency: string) =>
  Math.round(number(amount) * 10 ** fractionDigits(currency));
export const fromMinor = (minor: number, currency: string) =>
  Number((minor / 10 ** fractionDigits(currency)).toFixed(fractionDigits(currency)));

/** An entry without an amount, a currency or a day, from somewhere else, is left out. */
export const readEntries = (records: readonly CloudRecord[]): Entry[] =>
  records.flatMap(({ type, id, zoneId, payload }) => {
    const { amount, currency, day, repeat, until, except, monthDay } = payload;
    if (type !== entryType || !isCurrency(currency) || !isDay(day)) return [];
    const minor = toMinor(amount, currency);
    if (!minor) return [];
    const again = repeats.find((one) => one === repeat);
    return [
      {
        ...{ id, zoneId, minor, currency, day },
        title: text(payload.title).trim(),
        back: Math.min(minor, toMinor(payload.back, currency)),
        kind: kinds.find((one) => one === payload.category) ?? 'other',
        ...(again && { repeat: again }),
        ...(isDay(until) && { until }),
        except: Array.isArray(except) ? except.filter(isDay) : [],
        ...(typeof monthDay === 'number' &&
          Number.isInteger(monthDay) &&
          monthDay >= 1 &&
          monthDay <= 31 && { monthDay }),
        ...(text(payload.assetId) && {
          receipt: { assetId: text(payload.assetId), mime: text(payload.mime) },
        }),
        sample: payload.sample === true,
      },
    ];
  });

export interface Limit {
  id: string;
  zoneId: string;
  minor: number;
  currency: string;
}
/** Two devices without a connection can each make one. The later one counts. */
export const readLimit = (records: readonly CloudRecord[]): Limit | undefined =>
  records
    .filter(({ type, payload }) => type === limitType && isCurrency(payload.currency))
    .sort((a, b) => (a.id < b.id ? 1 : -1))
    .map(({ id, zoneId, payload }) => {
      const currency = payload.currency as string;
      return { id, zoneId, currency, minor: toMinor(payload.amount, currency) };
    })
    .find(({ minor }) => minor > 0);

/** What this person owes of the expenses in all trips. Whoever paid, everyone counts their part. */
export function readTripLines(
  records: readonly CloudRecord[],
  { me, zones }: { me?: string | undefined; zones: Readonly<JoinedZones> },
): Line[] {
  const byZone = Map.groupBy(records, ({ zoneId }) => zoneId);
  const created = (a: CloudRecord, b: CloudRecord) =>
    a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  return [...byZone.values()].flatMap((rows) => {
    // The current snapshot is keyed by zone and record, even if a page was replayed
    // or the zone contains a second trip header. Never total each header separately.
    if (!rows.some((row) => row.type === tripType)) return [];
    const current = new Map<string, CloudRecord>();
    for (const row of rows) {
      const previous = current.get(row.id);
      if (!previous || row.updatedAt >= previous.updatedAt) current.set(row.id, row);
    }
    const zone = [...current.values()].filter((row) => !row.deleted);
    const header = zone.filter(({ type }) => type === tripType).sort(created)[0];
    if (!header) return [];
    const people = zone.filter(({ type }) => type === 'tupa.participant').sort(created);
    // The first one made the trip, as in Trip itself.
    const own =
      people.find(({ payload }) => me !== undefined && payload.member === me) ??
      (Object.hasOwn(zones, header.zoneId) ? undefined : people[0]);
    if (!own) return [];
    return zone.flatMap(({ type, id, payload }): Line[] => {
      if (type !== 'tupa.purchase') return [];
      const { day, title, currency, totalMinor, payer, payers, shares } =
        payload.purchase as Purchase;
      const part = shares.find(({ participant }) => participant === own.id)?.minor;
      if (!part) return [];
      const paidBy = payer ?? payers?.[0]?.participant;
      const other = people.find((one) => one.id === paidBy && one.id !== own.id);
      return [
        {
          ...{ key: header.zoneId + '/' + id, day, currency, kind: 'trip', minor: part },
          title: title ?? text(header.payload.title),
          trip: {
            ...{ tripId: header.id, tripTitle: text(header.payload.title), total: totalMinor },
            ...(other && { payer: text(other.payload.name) }),
            people: shares.filter(({ minor }) => minor).length,
          },
        },
      ];
    });
  });
}

export type Usual = Pick<Entry, 'title' | 'minor' | 'currency' | 'kind'>;
/**
 * What someone writes down again and again, the most frequent first, with what it cost the last
 * time. Nobody has to set it up.
 */
export function usualOf(entries: readonly Entry[], today: string, most = 2): Usual[] {
  const since = addDays(today, -60);
  const lately = entries.filter(
    ({ title, day, repeat }) => title && !repeat && day > since && day <= today,
  );
  return [...Map.groupBy(lately, ({ title }) => plain(title))]
    .map(([, some]) => some.sort((a, b) => (a.day + a.id < b.day + b.id ? 1 : -1)))
    .filter((some) => some.length > 2)
    .sort((a, b) => b.length - a.length || (a[0]!.id < b[0]!.id ? 1 : -1))
    .slice(0, most)
    .map((some) => some[0]!)
    .map(({ title, minor, currency, kind }) => ({ title, minor, currency, kind }));
}

/** A trip that is under way, to offer it when something is written down. */
export function tripNow(records: readonly CloudRecord[], day: string) {
  for (const { type, id, payload, deleted } of records) {
    if (deleted || type !== tripType) continue;
    const { startDay, endDay = startDay } = (payload.tripV1 ?? {}) as Record<string, string>;
    if (dateSpan(startDay, endDay, day).kind === 'now') return { id, title: text(payload.title) };
  }
  return undefined;
}

export const monthOf = (day: string) => day.slice(0, 7);
export { addMonths, lastDay };

/** The days on which an entry comes, from its first day to `to`. */
export function daysOf(entry: Entry, to: string): string[] {
  const { day, repeat, until, except, monthDay = Number(day.slice(8)) } = entry;
  const end = until && until < to ? until : to;
  if (!repeat) return day <= to ? [day] : [];
  const days: string[] = [];
  if (repeat === 'week')
    for (let at = Date.parse(day), stop = Date.parse(end); at <= stop; at += 7 * 86_400_000)
      days.push(new Date(at).toISOString().slice(0, 10));
  else
    for (let month = monthOf(day); month <= monthOf(end);) {
      const next = dateOfMonth(month, monthDay);
      if (next >= day && next <= end) days.push(next);
      if (month >= monthOf(end) || (repeat === 'year' && month.slice(0, 4) === end.slice(0, 4)))
        break;
      month = addMonths(month, repeat === 'month' ? 1 : 12);
    }
  return days.filter((one) => !except.includes(one));
}

/** Every time that money was spent up to a day, the newest first. */
export function linesOf(entries: readonly Entry[], trips: readonly Line[], to: string): Line[] {
  const own = entries.flatMap((entry) =>
    daysOf(entry, to).map((day): Line => ({
      ...{ key: `${entry.id} ${day}`, day, title: entry.title, kind: entry.kind },
      ...{ minor: entry.minor - entry.back, currency: entry.currency, entry },
    })),
  );
  // Ids begin with the time they were made.
  return [...own, ...trips.filter(({ day }) => day <= to)].sort((a, b) =>
    b.day + b.key > a.day + a.key ? 1 : -1,
  );
}

/**
 * The currency of the sums: the chosen one, or that of the first entry, so that a holiday does not
 * turn a year of euros into yen.
 */
export const mainCurrency = (
  entries: readonly Entry[],
  chosen: string | undefined,
  region: string,
) =>
  chosen ??
  entries.reduce<Entry | undefined>((a, b) => (a && a.id < b.id ? a : b), undefined)?.currency ??
  region;

export interface Sum {
  minor: number;
  /** What has no known rate, in its own currency. */
  others: [currency: string, minor: number][];
}
export function sumOf(lines: readonly Line[], currency: string, rateOf: RateOf): Sum {
  let total = 0;
  const others = new Map<string, number>();
  for (const { minor, currency: from, day } of lines) {
    const rate = from === currency ? 1 : rateOf(from, day);
    if (rate === undefined) others.set(from, (others.get(from) ?? 0) + minor);
    else total += convert(minor, from, currency, rate);
  }
  return { minor: total, others: [...others] };
}

/** The sums of each category, the largest first. */
export function byKind(lines: readonly Line[], currency: string, rateOf: RateOf) {
  return [...Map.groupBy(lines, ({ kind }) => kind)]
    .map(([kind, some]) => ({ kind, lines: some, sum: sumOf(some, currency, rateOf) }))
    .sort((a, b) => b.sum.minor - a.sum.minor || a.kind.localeCompare(b.kind));
}

export const byDay = (lines: readonly Line[]) =>
  [...Map.groupBy(lines, ({ day }) => day)].map(([day, some]) => ({ day, lines: some }));
export const byMonth = (lines: readonly Line[]) =>
  [...Map.groupBy(lines, ({ day }) => monthOf(day))].map(([month, some]) => ({
    month,
    lines: some,
  }));

const plain = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
/** Every word has to be in the name, the category or the name of the trip. */
export function search(
  lines: readonly Line[],
  words: string,
  nameOf: (kind: Line['kind']) => string,
) {
  const all = plain(words).split(/\s+/);
  return lines.filter(({ title, kind, trip }) => {
    const text = plain([title, nameOf(kind), trip?.tripTitle].join(' '));
    return all.every((word) => text.includes(word));
  });
}
