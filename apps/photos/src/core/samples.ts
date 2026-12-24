import type { RecordStore, Write } from '@tupa/app-web/records';
import { addDays, today } from '@tupa/app-web/time';
import english from '../../shared/samples.en.json';
import { readPhotos } from './model';

interface Sample {
  file: string;
  title?: string;
  /** Counted from today. */
  day?: number;
  time?: string;
  /** From UTC. */
  offset?: string;
  lat?: number;
  lng?: number;
  size: number[];
  favorite?: boolean;
}
const samples: Sample[] = english;
const addressOf = (file: string) => `/photos/samples/${file}.webp`;
export const sampleFiles = samples.map(({ file }) => addressOf(file));

/** What the pictures are called in the other languages, by their files. */
const names: Record<string, () => Promise<{ default: Record<string, string> }>> = {
  'zh-Hans': () => import('../../shared/samples.zh-Hans.json'),
  'zh-Hant': () => import('../../shared/samples.zh-Hant.json'),
  ja: () => import('../../shared/samples.ja.json'),
  ko: () => import('../../shared/samples.ko.json'),
  fr: () => import('../../shared/samples.fr.json'),
  de: () => import('../../shared/samples.de.json'),
  es: () => import('../../shared/samples.es.json'),
};

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const own = (await names[locale]?.())?.default ?? {};
  const first = today(undefined, now);
  const writes = await Promise.all(
    samples.map(async ({ file, title, day, time, offset, lat, lng, size, favorite }) => {
      const response = await fetch(addressOf(file));
      if (!response.ok) throw Error(`${file} is missing.`);
      return {
        kind: 'create',
        type: 'tupa.photo',
        file: await response.blob(),
        payload: {
          ...(title ? { title: own[file] ?? title } : {}),
          ...(day === undefined ? {} : { takenAt: `${addDays(first, day)}T${time}:00${offset}` }),
          ...(lat === undefined ? {} : { location: { lat, lng: lng! } }),
          mime: 'image/webp',
          width: size[0]!,
          height: size[1]!,
          ...(favorite ? { favorite } : {}),
          sample: true,
        },
      } satisfies Write;
    }),
  );
  await store.write(store.getSnapshot().home!, writes);
}

/** Two trips as Trip would keep them, for someone who looks at the samples without an account. */
export async function addSampleTrips(store: RecordStore, locale: string) {
  const own = (await names[locale]?.())?.default ?? {};
  const trip = async (
    title: string,
    start: number,
    length: number,
    place: Record<string, string | number>,
  ) => {
    const from = addDays(today(), start);
    await store.createZone('Trip', {
      type: 'tupa.trip',
      payload: {
        title,
        sample: true,
        tripV1: { startDay: from, endDay: addDays(from, length - 1), destinations: [place] },
      },
    });
  };
  await trip(own['trip:kyoto'] ?? 'Seven days in Kyoto', -1, 7, {
    ...{ name: own['place:kyoto'] ?? 'Kyoto', latitude: 35.01, longitude: 135.77 },
  });
  await trip(own['trip:iceland'] ?? 'Around Iceland by van', -76, 6, {
    ...{ name: own['place:iceland'] ?? 'Reykjavík', latitude: 64.15, longitude: -21.94 },
  });
}

const samplesIn = (store: RecordStore) =>
  readPhotos(store.getSnapshot().records).filter(({ sample }) => sample);

export const hasSamples = (store: RecordStore) => samplesIn(store).length > 0;

export async function removeSamples(store: RecordStore) {
  const found = samplesIn(store);
  for (const zoneId of new Set(found.map((photo) => photo.zoneId)))
    await store.write(
      zoneId,
      found.filter((one) => one.zoneId === zoneId).map(({ id }) => ({ kind: 'remove', id })),
    );
}
