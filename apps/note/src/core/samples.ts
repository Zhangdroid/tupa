import type { RecordStore } from '@tupa/app-web/records';
import { addDays, today } from '@tupa/app-web/time';
import english from '../../shared/samples.en.json';
import { noteType, readNotes } from './model';
import { addressOf } from './refs';
import { readThing, readTrips, type Thing } from './things';

interface Sample {
  title?: string;
  /** How long ago it was last changed. */
  days: number;
  star?: boolean;
  /** The lines of the note. `{{photo:Name}}` is a record that is there already. */
  content: string[];
}
interface Samples {
  notes: Sample[];
  trips: { title: string; place: string; detail: string }[];
}
const other: Record<string, () => Promise<{ default: Samples }>> = {
  'zh-Hans': () => import('../../shared/samples.zh-Hans.json'),
  'zh-Hant': () => import('../../shared/samples.zh-Hans.json'),
};
const samplesIn = async (locale: string): Promise<Samples> =>
  (await other[locale]?.())?.default ?? english;

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const { notes } = await samplesIn(locale);
  const home = store.getSnapshot().home!;
  const day = today(undefined, now);
  // A trip under way comes first, then the next one.
  const [current, next] = readTrips(store.getSnapshot().records)
    .filter(({ from, to }) => from && to >= day)
    .sort((a, b) => (a.from < b.from ? -1 : 1));
  const linkOf = (thing: Pick<Thing, 'type' | 'zoneId' | 'id' | 'title'>) =>
    `[${thing.title.replace(/[[\]\\]/g, '\\$&')}](${addressOf(thing)})`;
  const find = (kind: string, name: string) => {
    if (kind === 'trip') return name === 'now' ? current : next;
    return store
      .getSnapshot()
      .records.map(readThing)
      .find((thing) => thing.kind === kind && thing.title === name);
  };
  // The first one changed is written first, because later ones name earlier ones.
  for (const { title, days, star, content } of notes.toSorted((a, b) => b.days - a.days)) {
    const lines = content.flatMap((line) => {
      let isMissing = false;
      const words = line.replace(/\{\{(\w+):(.+?)\}\}/g, (_, kind: string, name: string) => {
        const thing = find(kind, name);
        isMissing ||= !thing;
        return thing ? linkOf(thing) : '';
      });
      // Without the other apps a card has nothing to show, so its line goes.
      return isMissing ? [] : [words];
    });
    const words = lines.join('\n').replace(/\n{3,}/g, '\n\n');
    const { title: own = words.split('\n')[0]!, ...rest } = title ? { title } : { untitled: true };
    await store.write(home, [
      {
        ...{ kind: 'create', type: noteType },
        payload: {
          ...{ title: own, ...rest, content: words, sample: true },
          editedAt: new Date(now.getTime() - days * 86_400_000).toISOString(),
          ...(star ? { star } : {}),
        },
      },
    ]);
  }
}

/** Two trips as Trip would keep them, for someone who looks at the samples without an account. */
export async function addSampleTrips(store: RecordStore, locale: string) {
  const { trips } = await samplesIn(locale);
  const looks = [
    { scene: 'tower', start: -1, length: 7 },
    { scene: 'coast', start: 40, length: 5 },
  ];
  for (const [at, { title, place, detail }] of trips.entries()) {
    const { scene, start, length } = looks[at]!;
    const from = addDays(today(), start);
    const details = {
      startDay: from,
      endDay: addDays(from, length - 1),
      destinations: [{ name: place, detail }],
    };
    await store.createZone('Trip', {
      type: 'tupa.trip',
      payload: { title, scene, sample: true, tripV1: details },
    });
  }
}

const samplesOf = (store: RecordStore) =>
  readNotes(store.getSnapshot().records).filter(({ sample }) => sample);

export const hasSamples = (store: RecordStore) => samplesOf(store).length > 0;

export async function removeSamples(store: RecordStore) {
  const notes = samplesOf(store);
  for (const [zoneId, some] of Map.groupBy(notes, (note) => note.zoneId))
    await store.write(
      zoneId,
      some.map(({ id }) => ({ kind: 'remove', id })),
    );
}
