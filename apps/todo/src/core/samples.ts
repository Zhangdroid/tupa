import type { Write, RecordStore } from '@tupa/app-web/records';
import { noteType } from '@tupa/app-web/notes';
import { addDays, today } from '@tupa/app-web/time';
import english from '../../shared/samples.en.json';
import { dueOf } from './actions';
import { readTrips, taskType, travelerType, tripType } from './model';
import type { Repeat } from './repeat';

/** Days count from today. `done` is the day it was ticked off. */
interface Sample {
  title: string;
  day?: number;
  time?: string;
  repeat?: Repeat;
  notes?: string;
  done?: number;
  /** For the next trip, so many days before it. */
  trip?: boolean;
  lead?: number;
}
interface Samples {
  tasks: Sample[];
  trip: { title: string; place: string; country: string; tasks: string[] };
  note: { title: string; lines: string[] };
}
const other: Record<string, () => Promise<{ default: unknown }>> = {
  'zh-Hans': () => import('../../shared/samples.zh-Hans.json'),
  'zh-Hant': () => import('../../shared/samples.zh-Hans.json'),
};
const samplesIn = async (locale: string) =>
  ((await other[locale]?.())?.default ?? english) as Samples;

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const { tasks } = await samplesIn(locale);
  const { records, zones, home } = store.getSnapshot();
  const day = today(undefined, now);
  const next = readTrips(records, zones, day).find(({ from }) => from > addDays(day, 30));
  await store.write(
    home!,
    tasks.flatMap(({ title, notes, time, repeat, done, trip, lead, ...sample }): Write[] => {
      if (trip && !next) return [];
      const on = sample.day === undefined ? undefined : addDays(day, sample.day);
      const doneAt = new Date(now.getTime() + (done ?? 0) * 86_400_000).toISOString();
      return [
        {
          ...{ kind: 'create', type: taskType },
          payload: {
            ...{ title, sample: true },
            ...(notes && { notes }),
            ...(on && { due: dueOf(on, time) }),
            ...(repeat && { repeat: { ...repeat, from: on! } }),
            ...(done !== undefined && { done: true, doneAt }),
            ...(trip && { tripId: next!.id, daysBefore: lead! }),
          },
        },
      ];
    }),
  );
}

/** A trip and a note, as Trip and Note would keep them, for someone who looks without an account. */
export async function addSampleTrip(store: RecordStore, locale: string) {
  const { trip, note } = await samplesIn(locale);
  const { title, place, country, tasks } = trip;
  const from = addDays(today(), 38);
  const details = {
    startDay: from,
    endDay: addDays(from, 6),
    destinations: [{ name: place, country }],
  };
  await store.createZone(
    'Trip',
    { type: tripType, payload: { title, scene: 'coast', sample: true, tripV1: details } },
    [
      { type: travelerType, payload: { name: 'Mia' } },
      ...tasks.map((title) => ({ type: taskType, payload: { title, sample: true } })),
    ],
  );
  await store.write(store.getSnapshot().home!, [
    {
      ...{ kind: 'create', type: noteType },
      payload: {
        ...{ title: note.title, content: note.lines.join('\n'), sample: true },
        editedAt: new Date().toISOString(),
      },
    },
  ]);
}

/** Only the examples of this app. Those of Trip and Note belong to them. */
const samplesOf = (store: RecordStore) => {
  const { records, home } = store.getSnapshot();
  return records.filter(
    ({ type, zoneId, payload }) => type === taskType && zoneId === home && payload.sample === true,
  );
};
export const hasSamples = (store: RecordStore) => samplesOf(store).length > 0;

export async function removeSamples(store: RecordStore) {
  await store.write(
    store.getSnapshot().home!,
    samplesOf(store).map(({ id }) => ({ kind: 'remove', id })),
  );
}
