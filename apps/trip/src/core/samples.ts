import type { RecordStore } from '@tupa/app-web/records';
import {
  createTrip,
  newPurchase,
  newStop,
  removeTrip,
  type StopDetails,
  type StopInput,
} from './actions';
import type { TripDestination } from '@tupa/schemas/trip';
import type { WeatherCondition, WorldPhoto, WorldWeather } from '@tupa/schemas/world';
import { readTrip, readTrips, type StopKind } from './model';
import { addDays, today } from './time';

type SamplePlace = Omit<TripDestination, 'timeZone' | 'currency'>;
/** `day` counts from the first day. A stay says its `nights`, and `who` are positions in `people`. */
type SamplePlan = Pick<StopInput, 'title' | 'kind' | 'place' | 'notes' | 'time' | 'endTime'> &
  Omit<StopDetails, 'people'> & { day: number; nights?: number; who?: number[] };
interface Sample {
  title: string;
  destination: string;
  scene: string;
  photo?: WorldPhoto;
  /** The rest of the first destination, which a person would pick from the suggestions. */
  place: SamplePlace;
  /** Where the trip goes after that. */
  more?: SamplePlace[];
  timeZone: string;
  currency: string;
  budgetMinor?: number;
  /** Days from today. Undefined leaves the trip without dates. */
  starts?: number;
  length?: number;
  people: string[];
  plans?: SamplePlan[];
  ideas?: {
    kind: StopKind;
    name: string;
    notes?: string;
    location?: { lat: number; lng: number };
  }[];
  tasks?: { title: string; done: boolean }[];
  /** People are positions in `people`. */
  purchases?: { day: number; title: string; minor: number; payer: number; sharedBy: number[] }[];
}

/** Adds example trips around today's date. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const { default: samples }: { default: Sample[] } = await import(
    `../../shared/samples.${locale}.json`
  );
  for (const sample of samples) {
    const { timeZone, currency, starts, length = 1 } = sample;
    const first = starts === undefined ? undefined : addDays(today(timeZone, now), starts);
    const { zoneId } = await createTrip(store, {
      title: sample.title,
      scene: sample.scene,
      photo: sample.photo,
      people: sample.people,
      sample: true,
      details: {
        destination: sample.destination,
        destinations: [sample.place, ...(sample.more ?? [])].map((place) => ({
          ...place,
          timeZone,
          currency,
        })),
        timeZone,
        currency,
        budgetMinor: sample.budgetMinor,
        startDay: first,
        endDay: first && addDays(first, length - 1),
      },
    });
    const people = store
      .getSnapshot()
      .records.filter((r) => r.zoneId === zoneId && r.type === 'tupa.participant');
    // Records have no order of their own, so find each person by name.
    const ids = sample.people.map((name) => people.find((p) => p.payload.name === name)!.id);
    const plans = first ? (sample.plans ?? []) : [];
    await store.write(zoneId, [
      ...plans.map(({ day, nights, who, title, kind, place, notes, time, endTime, ...details }) =>
        newStop(
          {
            title,
            kind,
            place,
            notes,
            time,
            endTime,
            day: addDays(first!, day),
            endDay: nights ? addDays(first!, day + nights) : undefined,
            details: { ...details, people: who?.map((i) => ids[i]!) },
          },
          timeZone,
        ),
      ),
      ...(sample.ideas ?? []).map((payload) => ({
        kind: 'create' as const,
        type: 'tupa.place',
        payload,
      })),
      ...(sample.tasks ?? []).map((payload) => ({
        kind: 'create' as const,
        type: 'tupa.task',
        payload,
      })),
      ...(sample.purchases ?? []).map(({ day, title, minor, payer, sharedBy }) =>
        newPurchase({
          title,
          minor,
          currency,
          day: addDays(first!, day),
          payer: ids[payer]!,
          sharedBy: sharedBy.map((i) => ids[i]!),
        }),
      ),
    ]);
  }
}

const sampleTrips = (store: RecordStore) =>
  readTrips(store.getSnapshot().records).filter((trip) => trip.record.payload.sample);
export const hasSamples = (store: RecordStore) => sampleTrips(store).length > 0;
/** Takes out only the trips that `addSamples` made. */
export async function removeSamples(store: RecordStore) {
  for (const { record } of sampleTrips(store)) {
    const trip = readTrip(store.getSnapshot().records, record.id);
    if (trip) await removeTrip(store, trip);
  }
}

const climates: Record<string, [number, WeatherCondition]> = {
  JP: [9, 'partly-cloudy'],
  PT: [16, 'clear'],
  IS: [1, 'snow'],
  MA: [27, 'clear'],
};
const skies: [WeatherCondition, number, number][] = [
  ['clear', 11, 3],
  ['partly-cloudy', 9, 2],
  ['rain', 7, 4],
  ['clear', 12, 3],
  ['snow', 2, -3],
  ['cloudy', 6, 1],
  ['fog', 8, 2],
];
const week = (now: Date) =>
  skies.map(([condition, high, low], index) => ({
    day: addDays(today('Asia/Tokyo', now), index - 1),
    condition,
    high,
    low,
  }));

/** Made-up weather of any day. Days that no forecast reaches say what is usual. */
export function sampleDay(country: string | undefined, day: string, now: Date) {
  const near = sampleWeather(country, now)?.days.find((one) => one.day === day);
  if (near) return { ...near, kind: 'forecast' as const };
  const [temperature, usual] = climates[country ?? ''] ?? [];
  if (temperature === undefined || usual === undefined) return undefined;
  const past = day < today('UTC', now);
  // It changes a little from day to day.
  const turn = Number(day.slice(8)) % 4;
  const condition = turn === 1 ? 'partly-cloudy' : turn === 3 && past ? 'cloudy' : usual;
  return {
    day,
    condition,
    high: temperature + (past ? turn : turn / 2),
    low: temperature - 7 + (past ? turn : turn / 2),
    kind: past ? ('measured' as const) : ('usual' as const),
  };
}

/** Made-up weather, so that the samples show what a signed-in trip would. */
export function sampleWeather(country: string | undefined, now: Date): WorldWeather | undefined {
  const [temperature, condition] = climates[country ?? ''] ?? [];
  if (temperature === undefined || condition === undefined) return undefined;
  const hour = now.getUTCHours() + { JP: 9, PT: 0, IS: 0, MA: 1 }[country as 'JP']!;
  return {
    now: { temperature, condition, daylight: hour % 24 >= 7 && hour % 24 < 18 },
    days: country === 'JP' ? week(now) : [],
    source: 'Samples',
    sourceUrl: 'https://tupa.one',
  };
}
