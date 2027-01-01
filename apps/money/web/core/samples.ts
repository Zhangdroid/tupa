import type { RecordStore } from '@tupa/app-web/records';
import { addDays, today } from '@tupa/app-web/time';
import { equalShares } from '@tupa/schemas/finance';
import english from '../../shared/samples.en.json';
import chinese from '../../shared/samples.zh-Hans.json';
import { addMonths, entryType, monthOf, readEntries } from './model';

interface Sample {
  title: string;
  category: string;
  /** How many days ago the last one was. With `every` there are more before it, these days apart. */
  ago: number;
  every?: number;
  /** What it cost, one time after the other, so that no two months look the same. */
  amounts: number[];
  currency?: string;
  back?: number;
}
interface Samples {
  currency: string;
  entries: Sample[];
  /** What comes again, on this day of the month. */
  again: { title: string; category: string; amount: number; date: number; repeat?: string }[];
  /** A trip with friends. Each expense has a name, a day of the trip and the smallest units paid. */
  trip: {
    title: string;
    place: string;
    currency?: string;
    people: string[];
    expenses: [string, number, number][];
  };
}
const samplesFor = (locale: string) =>
  (locale.startsWith('zh') ? chinese : english) as unknown as Samples;

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const { currency, entries, again } = samplesFor(locale);
  const day = today(undefined, now);
  const first = addMonths(monthOf(day), -4);
  const payloads = [
    ...again.map(({ title, category, amount, date, repeat = 'month' }) => ({
      ...{ title, category, amount, currency, repeat },
      day: `${first}-${String(date).padStart(2, '0')}`,
    })),
    ...entries.flatMap(({ title, category, amounts, ago, every, ...rest }) =>
      Array.from({ length: every ? Math.floor((100 - ago) / every) : 1 }, (_, index) => ({
        ...{ title, category, amount: amounts[index % amounts.length]!, currency, ...rest },
        day: addDays(day, -ago - index * (every ?? 0)),
      })),
    ),
  ];
  payloads.sort((a, b) => a.day.localeCompare(b.day));
  await store.write(
    store.getSnapshot().home!,
    payloads.map((payload) => ({
      ...{ kind: 'create', type: entryType },
      payload: { ...payload, sample: true },
    })),
  );
}

/** A trip as Trip would keep it, for someone who looks at the samples without an account. */
export async function addSampleTrips(store: RecordStore, locale: string) {
  const { trip, currency } = samplesFor(locale);
  const from = addDays(today(), -9);
  const { zoneId } = await store.createZone(
    'Trip',
    {
      type: 'tupa.trip',
      payload: {
        ...{ title: trip.title, scene: 'coast', sample: true },
        tripV1: { startDay: from, endDay: addDays(from, 3), destinations: [{ name: trip.place }] },
      },
    },
    trip.people.map((name) => ({ type: 'tupa.participant', payload: { name } })),
  );
  const people = store
    .getSnapshot()
    .records.filter(({ type, zoneId: zone }) => zone === zoneId && type === 'tupa.participant');
  await store.write(
    zoneId,
    trip.expenses.map(([title, day, totalMinor]) => ({
      ...{ kind: 'create', type: 'tupa.purchase' },
      payload: {
        purchase: {
          ...{ title, currency: trip.currency ?? currency, totalMinor, day: addDays(from, day) },
          payer: people[0]!.id,
          shares: equalShares(
            totalMinor,
            people.map(({ id }) => id),
          ),
        },
      },
    })),
  );
}

const samplesOf = (store: RecordStore) =>
  readEntries(store.getSnapshot().records).filter(({ sample }) => sample);
export const hasSamples = (store: RecordStore) => samplesOf(store).length > 0;
export async function removeSamples(store: RecordStore) {
  for (const [zoneId, some] of Map.groupBy(samplesOf(store), (entry) => entry.zoneId))
    await store.write(
      zoneId,
      some.map(({ id }) => ({ kind: 'remove', id })),
    );
}
