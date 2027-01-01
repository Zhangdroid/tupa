import type { RecordStore, Write } from '@tupa/app-web/records';
import { addDays, today } from '@tupa/app-web/time';
import english from '../../shared/samples.en.json';
import chinese from '../../shared/samples.zh-Hans.json';
import { bookType, entryType, fileType, readBooks } from './model';

interface Sample {
  title: string;
  author: string;
  year?: number;
  /** The name of its file and of its cover. */
  book: string;
  letters: number;
  pages: number;
  /** The letter that someone has got to. */
  place: number;
  reached?: string;
  /** Days, counted from today. Nothing when nobody has opened it yet. */
  opened?: number;
  entries: {
    day: number;
    page?: number;
    quote: string;
    thought?: string;
    place?: number;
    until?: number;
  }[];
}
const coverOf = (book: string) => `/book/samples/${book}.webp`;
const fileOf = (book: string) => `/book/samples/${book}.epub`;
const samples: Sample[] = english;
const chineseSamples: Sample[] = chinese;
export const sampleFiles = [
  ...new Set([...samples, ...chineseSamples].flatMap(({ book }) => [coverOf(book), fileOf(book)])),
];
const get = async (address: string) => {
  const response = await fetch(address);
  if (!response.ok) throw Error(`${address} is missing.`);
  return response.blob();
};

/** The paper of each cover, until its picture is there. */
const papers: Record<string, string> = {
  'whale-en': '#c8d8dc',
  'alice-en': '#f4eee0',
  'paradise-en': '#1a1423',
  'arden-en': '#e6e0c4',
  'analects-zh': '#e4dcc8',
  'essays-zh': '#7c2f2a',
  'dreams-zh': '#20364a',
  'tang-zh': '#d9e4dc',
  'songs-zh': '#2d2350',
};

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const first = today(undefined, now);
  const own = locale === 'zh-Hans' ? chineseSamples : samples;
  const home = store.getSnapshot().home!;
  const books = await Promise.all(
    // The first one was added last.
    own.toReversed().map(async ({ title, author, year, pages, book }): Promise<Write> => ({
      ...{ kind: 'create', type: bookType, file: await get(coverOf(book)) },
      payload: {
        ...{ title, author, pages, ...(year && { year }) },
        cover: { width: 600, height: 900, color: papers[book]! },
        sample: true,
      },
    })),
  );
  const ids = (await store.write(home, books)).toReversed();
  await store.write(
    home,
    await Promise.all(
      own.map(async ({ book, title, letters, place, opened, reached }, at): Promise<Write> => ({
        ...{ kind: 'create', type: fileType, file: await get(fileOf(book)) },
        payload: {
          ...{ bookId: ids[at]!, name: `${title}.epub`, letters, place, sample: true },
          ...(opened !== undefined && {
            opened: new Date(now.getTime() + opened * 86_400_000).toISOString(),
          }),
          ...(reached === 'end' && { done: true }),
        },
      })),
    ),
  );
  await store.write(
    home,
    own
      .flatMap(({ entries }, at) => entries.map((entry) => ({ ...entry, bookId: ids[at]! })))
      .sort((a, b) => a.day - b.day)
      .map(({ day, ...entry }) => ({
        ...{ kind: 'create', type: entryType },
        payload: { ...entry, day: addDays(first, day), sample: true },
      })),
  );
}

export const hasSamples = (store: RecordStore) =>
  readBooks(store.getSnapshot().records).some(({ sample }) => sample);

/** Takes them out with everything that was written about them, but keeps the own books. */
export async function removeSamples(store: RecordStore) {
  const found = readBooks(store.getSnapshot().records).filter(({ sample }) => sample);
  const byZone = Map.groupBy(
    found.flatMap(({ id, zoneId, notes, file }) => [
      ...(file ? [{ id: file.id, zoneId: file.zoneId }] : []),
      ...notes.filter(({ foreign }) => !foreign).map((note) => ({ id: note.id, zoneId })),
      { id, zoneId },
    ]),
    ({ zoneId }) => zoneId,
  );
  for (const [zoneId, records] of byZone)
    await store.write(
      zoneId,
      records.map(({ id }) => ({ kind: 'remove', id })),
    );
}
