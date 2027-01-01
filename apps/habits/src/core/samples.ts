import type { Payload } from '@tupa/schemas';
import type { RecordStore, Write } from '@tupa/app-web/records';
import { addDays, dayRange, today } from '@tupa/app-web/time';
import english from '../../shared/samples.en.json';
import {
  bookFileType,
  bookType,
  habitType,
  monthType,
  readTrips,
  tripType,
  weekdayOf,
  type Mark,
} from './model';

/** Days count back from today. */
interface Sample {
  title: string;
  icon: string;
  since: number;
  /** The share of days that were kept, spread as they are in life. */
  kept: number;
  /** All of the last days, so many until yesterday. */
  row?: number;
  /** All of so many days further back. */
  longest?: number;
  at: string;
  times?: number;
  count?: number;
  /** On one weekday: the one so many days from now, so that it is never today. */
  on?: number;
  /** The weekday that is hardest, where 0 is Sunday. */
  weak?: number;
  today?: number;
  /** It rests since so many days. */
  rest?: number;
  source?: string;
}
interface Samples {
  habits: Sample[];
  book: { title: string; author: string };
  trip: { title: string; place: string; country: string };
}
const other: Record<string, () => Promise<{ default: unknown }>> = {
  'zh-Hans': () => import('../../shared/samples.zh-Hans.json'),
  'zh-Hant': () => import('../../shared/samples.zh-Hans.json'),
};
const samplesIn = async (locale: string) =>
  ((await other[locale]?.())?.default ?? english) as Samples;

/** Looks like chance and is the same at every visit. */
const chance = (a: number, b: number) => {
  const wave = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return wave - Math.floor(wave);
};
const later = (clock: string, by: number) => {
  const all = (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) + by + 1440) % 1440;
  return `${String(Math.floor(all / 60)).padStart(2, '0')}:${String(all % 60).padStart(2, '0')}`;
};

/** What was done, day by day, of one example. */
function marksOf(sample: Sample, now: string, seed: number, away: ReadonlySet<string>) {
  const { since, kept, row = 0, longest = 0, at, times, count = 1, on, weak, rest = 0 } = sample;
  const marks = new Map<string, Mark>();
  // The days of a trip do not count, so a row reaches back beyond them.
  let sure = 0;
  for (let left = row; left;) if (!away.has(addDays(now, -++sure))) left--;
  for (let ago = since; ago > rest; ago--) {
    const day = addDays(now, -ago);
    if (on !== undefined && weekdayOf(day) !== weekdayOf(addDays(now, on))) continue;
    const isSure = ago <= sure || (ago > sure + 20 && ago <= sure + 20 + longest);
    const odds = weekdayOf(day) === weak ? kept * 0.45 : kept;
    // Before a row stands a missed day, or the row would be longer.
    const isKept = times ? ago % 2 === 0 : isSure || (ago > sure + 3 && chance(ago, seed) < odds);
    const clock = later(at, Math.round(chance(ago, seed + 9) * 50 - 25));
    if (isKept) marks.set(day, { count, at: clock });
    else if (count > 1) marks.set(day, { count: 1 + Math.floor(chance(ago, seed) * (count - 1)) });
  }
  if (sample.today) marks.set(now, { count: sample.today, at });
  return marks;
}

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, at = new Date()) {
  const { habits, book } = await samplesIn(locale);
  const now = today(undefined, at);
  const { records, zones, home } = store.getSnapshot();
  // Whoever looks at the examples is on a trip in Trip. Their habits go on, and only older trips are left out.
  const trips = readTrips(records, zones);
  const counted = trips.filter(({ to }) => to >= now).map(({ id }) => id);
  const away = new Set(trips.flatMap(({ from, to }) => (to < now ? dayRange(from, to) : [])));
  const ids = await store.write(
    home!,
    habits.map(({ title, icon, since, times, count = 1, on, rest, source }): Write => {
      const from = addDays(now, -since);
      const rhythm = {
        ...{ from, count },
        ...(times && { times }),
        ...(on !== undefined && { days: [weekdayOf(addDays(now, on))] }),
      };
      return {
        ...{ kind: 'create', type: habitType },
        payload: {
          ...{ title, icon, from, rhythms: [rhythm], counted, sample: true },
          ...(rest && { rests: [{ from: addDays(now, 1 - rest) }] }),
          ...(source && { source }),
        } as unknown as Payload,
      };
    }),
  );
  const months = habits.flatMap((sample, seed) =>
    [...Map.groupBy(marksOf(sample, now, seed, away), ([day]) => day.slice(0, 7))].map(
      ([month, days]): Write => ({
        ...{ kind: 'create', type: monthType },
        payload: {
          ...{ habitId: ids[seed]!, month, sample: true },
          ...Object.fromEntries(
            // Last night’s page in Book says by itself that someone has read.
            days
              .filter(([day]) => !sample.source || day !== addDays(now, -1))
              .map(([day, mark]) => [day, { ...mark }]),
          ),
        } as unknown as Payload,
      }),
    ),
  );
  for (let first = 0; first < months.length; first += 50)
    await store.write(home!, months.slice(first, first + 50));
  if (records.some(({ type }) => type === bookFileType)) return;
  const night = new Date(at);
  night.setDate(night.getDate() - 1);
  night.setHours(22, 20, 0, 0);
  const [bookId] = await store.write(home!, [
    { kind: 'create', type: bookType, payload: { ...book, sample: true } },
  ]);
  await store.write(home!, [
    {
      ...{ kind: 'create', type: bookFileType },
      payload: { bookId: bookId!, name: book.title, opened: night.toISOString(), sample: true },
    },
  ]);
}

/** A trip as Trip would keep it, for someone who looks without an account. */
export async function addSampleTrip(store: RecordStore, locale: string) {
  const { trip } = await samplesIn(locale);
  const from = addDays(today(), -19);
  await store.createZone('Trip', {
    type: tripType,
    payload: {
      ...{ title: trip.title, scene: 'coast', sample: true },
      tripV1: {
        ...{ startDay: from, endDay: addDays(from, 2) },
        destinations: [{ name: trip.place, country: trip.country }],
      },
    },
  });
}

/** With them goes what they needed of Book, unless Book itself has put it there. */
const samplesOf = (store: RecordStore) => {
  const { records, home } = store.getSnapshot();
  const own = records.filter(
    ({ type, zoneId, payload }) =>
      (type === habitType || type === monthType) && zoneId === home && payload.sample === true,
  );
  const habits = new Set(own.map(({ id }) => id));
  // A month that began after the examples came belongs to them too.
  const more = records.filter(
    ({ id, type, payload }) =>
      type === monthType && !habits.has(id) && habits.has(String(payload.habitId)),
  );
  const books = records.filter(
    ({ type, payload }) =>
      type === bookFileType && payload.sample === true && payload.assetId === undefined,
  );
  const shelf = new Set(books.map(({ payload }) => payload.bookId));
  return own.length
    ? [...own, ...more, ...books, ...records.filter(({ id }) => shelf.has(id))]
    : own;
};
export const hasSamples = (store: RecordStore) => samplesOf(store).length > 0;

export async function removeSamples(store: RecordStore) {
  const all = samplesOf(store);
  for (let first = 0; first < all.length; first += 50)
    await store.write(
      store.getSnapshot().home!,
      all.slice(first, first + 50).map(({ id }) => ({ kind: 'remove', id })),
    );
}
