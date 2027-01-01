import type { RecordStore, Write } from '@tupa/app-web/records';
import type { Payload } from '@tupa/schemas';
import type { Article } from '../page/article';
import { passages, write } from '../page/markdown';
import { nameOf } from './address';
import {
  markType,
  pageType,
  pictureType,
  readPages,
  sameAddress,
  type Mark,
  type Page,
  type Reason,
} from './model';

/** Puts back what an action has changed. */
export type Undo = () => Promise<unknown>;

/** Sets the fields that say something and takes the others off. */
function update(id: string, fields: Payload): Extract<Write, { kind: 'update' }> {
  const patch: Payload = {};
  const unset: string[] = [];
  for (const [key, value] of Object.entries(fields))
    if (value === '' || value === 0 || value === false || value === null) unset.push(key);
    else patch[key] = value;
  return { kind: 'update', id, patch, ...(unset.length ? { unset } : {}) };
}

/**
 * Keeps addresses. Their text follows by itself. One that is there already is not kept twice, and
 * comes back in `known`.
 */
export async function keep(
  store: RecordStore,
  addresses: readonly string[],
  day: string,
  /** The title that another app has given along. */
  title = '',
) {
  const { records, home } = store.getSnapshot();
  const pages = readPages(records);
  const known: Page[] = [];
  const fresh = addresses.filter((address) => {
    const page = sameAddress(pages, address);
    if (page) known.push(page);
    return !page;
  });
  const added = fresh.length
    ? await store.write(
        home!,
        // The first of a list shall stand first, and the newest one does.
        fresh.toReversed().map((url) => ({
          kind: 'create',
          type: pageType,
          payload: { url, title: title || nameOf(url), kept: day },
        })),
      )
    : [];
  const undo: Undo = () =>
    store.write(
      home!,
      added.map((id) => ({ kind: 'remove', id })),
    );
  return { added: added.toReversed(), known, undo };
}

/** What a page says about itself. A title that someone has corrected stays. */
const facts = (article: Article, isNamed: boolean): Payload => ({
  ...(isNamed || !article.title ? {} : { title: article.title }),
  site: article.site,
  author: article.author,
  published: article.published,
  language: article.language,
  excerpt: article.excerpt,
  cover: article.cover,
});
const isNamed = (store: RecordStore, id: string) =>
  store.getSnapshot().records.find((record) => record.id === id)?.payload.named === true;

/** Puts the text with its page. One without anything to read stays an address with a picture. */
export function putText(store: RecordStore, { id, zoneId }: Page, article: Article) {
  const own = facts(article, isNamed(store, id));
  if (!article.blocks.length)
    return store.write(zoneId, [update(id, { ...own, text: 'none', why: 'empty' })]);
  const change = update(id, {
    ...own,
    ...{ mime: 'text/markdown', letters: article.letters, minutes: article.minutes },
    ...{ text: '', why: '' },
  });
  change.file = new Blob([write(article.blocks)], { type: 'text/markdown' });
  return store.write(zoneId, [change]);
}
/** The same words may stand in a text twice. */
function nearest(text: string, words: string, place: number) {
  let found: number | undefined;
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1))
    if (found === undefined || Math.abs(at - place) < Math.abs(found - place)) found = at;
  return found;
}

/**
 * Puts a longer text in the place of one that broke off. What was marked is found again by its
 * words. A line that is gone from the text stays in the list.
 */
export async function putWhole(store: RecordStore, page: Page, article: Article) {
  await putText(store, page, article);
  const text = passages(article.blocks).join('');
  const moved = page.marks.map(({ id, quote, place }) => {
    const found = nearest(text, quote, place?.[0] ?? 0);
    return update(
      id,
      found === undefined
        ? { place: null, until: null }
        : { place: found, until: found + quote.length },
    );
  });
  if (moved.length) await store.write(page.zoneId, moved);
}
/** The page did not come. Without `why` it is asked for once more. */
export const putReason = (store: RecordStore, { id, zoneId }: Page, why?: Reason) =>
  store.write(zoneId, [update(id, why ? { text: 'none', why } : { text: '', why: '' })]);

export interface NewPicture {
  file: Blob;
  from: string;
  width: number;
  height: number;
}
export const putPicture = (
  store: RecordStore,
  { id, zoneId }: Page,
  { file, ...picture }: NewPicture,
) =>
  store.write(zoneId, [
    { kind: 'create', type: pictureType, file, payload: { pageId: id, ...picture } },
  ]);

export const savePlace = (store: RecordStore, { id, zoneId }: Page, place: number, day: string) =>
  store.write(zoneId, [update(id, { place, opened: day })]);

/** `day` is when it was read. Without one it goes back on the list, and begins at its start. */
export async function setRead(store: RecordStore, page: Page, day: string): Promise<Undo> {
  const { id, zoneId, read, place } = page;
  await store.write(zoneId, [
    update(id, day ? { read: day } : { read: '', ...(read && { place: 0 }) }),
  ]);
  return () => store.write(zoneId, [update(id, { read, place })]);
}
/** Another one shall stand in front. `moment` is the time of that, down to the second. */
export const putOff = (store: RecordStore, { id, zoneId }: Page, moment: string) =>
  store.write(zoneId, [update(id, { later: moment })]);
export const setLoved = (store: RecordStore, { id, zoneId }: Page, loved: boolean) =>
  store.write(zoneId, [update(id, { loved })]);

export const rename = (store: RecordStore, { id, zoneId }: Page, title: string) =>
  store.write(zoneId, [update(id, { title: title.trim(), named: true })]);

/** Takes the page away with its pictures and what was marked in it. */
export async function removePage(store: RecordStore, page: Page): Promise<Undo> {
  const { zoneId, id } = page;
  const own = store
    .getSnapshot()
    .records.filter(
      ({ type, payload }) => (type === pictureType || type === markType) && payload.pageId === id,
    );
  const ids = [...own.map((record) => record.id), id];
  await store.write(
    zoneId,
    ids.map((id) => ({ kind: 'remove', id })),
  );
  return () =>
    store.write(
      zoneId,
      ids.toReversed().map((id) => ({ kind: 'restore', id })),
    );
}

export interface NewMark {
  quote: string;
  thought: string;
  place: readonly [number, number];
}
/** Lines that touch each other become one. What was thought about them comes along. */
export async function addMark(
  store: RecordStore,
  page: Page,
  { quote, thought, place: [from, until] }: NewMark,
  day: string,
  /** The words between two letters of the text. */
  wordsBetween: (from: number, until: number) => string = () => quote,
): Promise<Undo> {
  const touched = page.marks.filter(({ place }) => place && place[0] < until && place[1] > from);
  const start = Math.min(from, ...touched.map(({ place }) => place![0]));
  const end = Math.max(until, ...touched.map(({ place }) => place![1]));
  const thoughts = [...touched.map((mark) => mark.thought), thought.trim()].filter(Boolean);
  const { patch } = update('', {
    ...{ pageId: page.id, day, place: start, until: end },
    quote: touched.length ? wordsBetween(start, end) : quote,
    thought: thoughts.join('\n'),
  });
  const [id] = await store.write(page.zoneId, [
    { kind: 'create', type: markType, payload: patch },
    ...touched.map(({ id }) => ({ kind: 'remove', id }) as const),
  ]);
  return () =>
    store.write(page.zoneId, [
      ...touched.map(({ id }) => ({ kind: 'restore', id }) as const),
      { kind: 'remove', id: id! },
    ]);
}
export const setThought = (store: RecordStore, { id, zoneId }: Mark, thought: string) =>
  store.write(zoneId, [update(id, { thought: thought.trim() })]);
export async function removeMark(store: RecordStore, { id, zoneId }: Mark): Promise<Undo> {
  await store.write(zoneId, [{ kind: 'remove', id }]);
  return () => store.write(zoneId, [{ kind: 'restore', id }]);
}
