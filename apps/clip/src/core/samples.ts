import type { RecordStore, Write } from '@tupa/app-web/records';
import { addDays, today } from '@tupa/app-web/time';
import { minutesOf } from '../page/article';
import { passages, pictures, read } from '../page/markdown';
import english from '../../shared/samples.en.json';
import chinese from '../../shared/samples.zh-Hans.json';
import { markType, pageType, pictureType, readPages } from './model';

interface Sample {
  url: string;
  title: string;
  site?: string;
  author?: string;
  published?: string;
  excerpt?: string;
  /** The name of the file with its text. Without one only the address is kept. */
  text?: string;
  why?: string;
  /** Its pictures: the address on the site, the name of the file here and its size. */
  pictures?: { from: string; file: string; width: number; height: number }[];
  cover?: string;
  /** Days, counted from today. */
  kept: number;
  read?: number;
  opened?: number;
  /** The share that was read, from 0 to 1. */
  share?: number;
  loved?: boolean;
  /** Words of the text, and what someone thought about them. */
  marks?: { quote: string; thought?: string; day: number }[];
}
const samples: Record<'en' | 'zh-Hans', Sample[]> = { en: english, 'zh-Hans': chinese };
const addressOf = (file: string) => `/clip/samples/${file}`;
export const sampleFiles = [
  ...new Set(
    Object.values(samples)
      .flat()
      .flatMap(({ text, pictures = [] }) => [
        ...(text ? [text] : []),
        ...pictures.map((one) => one.file),
      ])
      .map(addressOf),
  ),
];
const get = async (file: string) => {
  const response = await fetch(addressOf(file));
  if (!response.ok) throw Error(`${file} is missing.`);
  return response.blob();
};

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const first = today(undefined, now);
  const dayOf = (day: number) => addDays(first, day);
  // The first one was added last.
  const own = samples[locale === 'zh-Hans' ? 'zh-Hans' : 'en'].toReversed();
  const home = store.getSnapshot().home!;
  const words: string[] = [];
  const pages = await Promise.all(
    own.map(async (one, at): Promise<Write> => {
      const { url, title, site, author, published, excerpt, cover, loved, why } = one;
      const file = one.text ? await get(one.text) : undefined;
      const all = file ? passages(read(await file.text())).join('') : '';
      words[at] = all;
      return {
        kind: 'create',
        type: pageType,
        ...(file && { file: new Blob([file], { type: 'text/markdown' }) }),
        payload: {
          ...JSON.parse(
            JSON.stringify({ url, title, site, author, published, excerpt, cover, loved, why }),
          ),
          kept: dayOf(one.kept),
          ...(file
            ? { mime: 'text/markdown', letters: all.length, minutes: minutesOf(all) }
            : { text: 'none' }),
          language: locale === 'zh-Hans' ? 'zh-Hans' : 'en',
          ...(one.read !== undefined && { read: dayOf(one.read) }),
          ...(one.opened !== undefined && { opened: dayOf(one.opened) }),
          ...(one.share && { place: Math.floor(all.length * one.share) }),
          sample: true,
        },
      };
    }),
  );
  const ids = await store.write(home, pages);
  const rest = await Promise.all(
    own.flatMap(({ pictures = [], marks = [] }, at): (Write | Promise<Write>)[] => [
      ...pictures.map(async ({ file, ...picture }): Promise<Write> => ({
        kind: 'create',
        type: pictureType,
        file: await get(file),
        payload: { pageId: ids[at]!, ...picture, sample: true },
      })),
      ...marks.map(({ quote, thought, day }): Write => {
        const place = words[at]!.indexOf(quote);
        if (place < 0) throw Error(`“${quote}” is not in the text.`);
        return {
          kind: 'create',
          type: markType,
          payload: {
            ...{ pageId: ids[at]!, day: dayOf(day), quote, ...(thought && { thought }) },
            ...{ place, until: place + quote.length, sample: true },
          },
        };
      }),
    ]),
  );
  if (rest.length) await store.write(home, rest);
}

const samplesIn = (store: RecordStore) =>
  readPages(store.getSnapshot().records).filter(({ sample }) => sample);
export const hasSamples = (store: RecordStore) => samplesIn(store).length > 0;

/** Takes them out with everything that belongs to them, but keeps the own pages. */
export async function removeSamples(store: RecordStore) {
  const pages = new Set(samplesIn(store).map(({ id }) => id));
  const gone = store
    .getSnapshot()
    .records.filter(({ id, payload }) => pages.has(id) || pages.has(payload.pageId as string));
  for (const [zoneId, records] of Map.groupBy(gone, ({ zoneId }) => zoneId))
    await store.write(
      zoneId,
      records.map(({ id }) => ({ kind: 'remove', id })),
    );
}

/** The pictures that a text shows, for the check that none is missing. */
export const picturesIn = (markdown: string) => pictures(read(markdown));
