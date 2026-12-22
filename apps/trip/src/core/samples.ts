import type { RecordStore } from '@tupa/app-web/records';
import chinese from '../../shared/samples.zh-Hans.json';
import english from '../../shared/samples.en.json';
import { createTrip, savePurchase, saveStop, type StopInput } from './actions';
import type { TripDestination } from '@tupa/schemas/trip';
import type { WeatherCondition, WorldPhoto, WorldWeather } from '@tupa/schemas/world';
import type { StopKind } from './model';
import { addDays, today } from './time';

interface Sample {
  title: string;
  destination: string;
  scene: string;
  photo?: WorldPhoto;
  /** The rest of the destination, which a person would pick from the suggestions. */
  place?: Omit<TripDestination, 'name' | 'timeZone' | 'currency'> & { name: string };
  timeZone: string;
  currency: string;
  budgetMinor?: number;
  /** Days from today. Undefined leaves the trip without dates. */
  starts?: number;
  length?: number;
  people: string[];
  /** `day` counts from the first day. */
  plans?: (Pick<StopInput, 'title' | 'kind' | 'place' | 'notes' | 'time' | 'endTime'> & {
    day: number;
  })[];
  ideas?: { kind: StopKind; name: string; notes?: string }[];
  tasks?: { title: string; done: boolean }[];
  /** People are positions in `people`. */
  purchases?: { day: number; title: string; minor: number; payer: number; sharedBy: number[] }[];
}

/** Fill an empty store with example trips around today's date. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  for (const sample of (locale.startsWith('zh') ? chinese : english) as Sample[]) {
    const { timeZone, currency, starts, length = 1 } = sample;
    const first = starts === undefined ? undefined : addDays(today(timeZone, now), starts);
    const { zoneId } = await createTrip(store, {
      title: sample.title,
      scene: sample.scene,
      photo: sample.photo,
      people: sample.people,
      details: {
        destination: sample.destination,
        destinations: sample.place && [{ ...sample.place, timeZone, currency }],
        timeZone,
        currency,
        budgetMinor: sample.budgetMinor,
        startDay: first,
        endDay: first && addDays(first, length - 1),
      },
    });
    const trip = { zoneId, timeZone };
    if (first)
      for (const { day, time, ...plan } of sample.plans ?? [])
        await saveStop(store, trip, { ...plan, day: addDays(first, day), time });
    await store.write(zoneId, [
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
    ]);
    const people = store
      .getSnapshot()
      .records.filter((r) => r.zoneId === zoneId && r.type === 'tupa.participant');
    // Records have no order of their own, so find each person by name.
    const ids = sample.people.map((name) => people.find((p) => p.payload.name === name)!.id);
    for (const { day, title, minor, payer, sharedBy } of sample.purchases ?? [])
      await savePurchase(store, zoneId, {
        title,
        minor,
        currency,
        day: addDays(first!, day),
        payer: ids[payer]!,
        sharedBy: sharedBy.map((i) => ids[i]!),
      });
  }
}

const climates: Record<string, [number, WeatherCondition]> = {
  JP: [9, 'partly-cloudy'],
  PT: [16, 'clear'],
  MA: [27, 'clear'],
};
/** Made-up weather, so that the samples show what a signed-in trip would. */
export function sampleWeather(country: string | undefined, now: Date): WorldWeather | undefined {
  const [temperature, condition] = climates[country ?? ''] ?? [];
  if (temperature === undefined || condition === undefined) return undefined;
  const hour = now.getUTCHours() + { JP: 9, PT: 0, MA: 1 }[country as 'JP']!;
  return {
    now: { temperature, condition, daylight: hour % 24 >= 7 && hour % 24 < 18 },
    days: [],
    source: 'Samples',
    sourceUrl: 'https://tupa.one',
  };
}
