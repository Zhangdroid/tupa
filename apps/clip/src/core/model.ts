import type { CloudRecord } from '@tupa/schemas';
import { appDeclaration } from '@tupa/schemas/apps';
import { hostOf } from '../page/article';
import { keyOf } from './address';
import declared from '../../shared/types.json';

/** Pages are the bookmarks that every app knows, so a note can show one and an assistant can add one. */
export const pageType = 'tupa.bookmark';
/** A copy of a picture of a page. The one without a page around it is its cover. */
export const pictureType = 'app.clip.picture';
export const markType = 'app.clip.mark';
/** Which fields mean something to search and to an assistant. */
export const { types } = appDeclaration.parse({
  version: 2,
  appId: 'app.clip',
  types: declared,
});

/** `waiting` for its text, `kept` with it, or `none`: only the address is there. */
export type PageState = 'waiting' | 'kept' | 'none';
/** Why there is no text. The last one means that the page came and had nothing to read in it. */
export const reasons = [
  ...(['private', 'missing', 'closed', 'unreachable', 'large', 'type', 'off'] as const),
  'empty',
] as const;
export type Reason = (typeof reasons)[number];

export interface Picture {
  id: string;
  zoneId: string;
  assetId: string;
  /** Where it was on the site. The text names it by that. */
  from: string;
  width: number;
  height: number;
}
export interface Mark {
  id: string;
  zoneId: string;
  pageId: string;
  day: string;
  quote: string;
  thought: string;
  /** The letters of the text that it lies on, from the first up to the one after the last. */
  place: [number, number] | undefined;
}
export interface Page {
  id: string;
  zoneId: string;
  url: string;
  title: string;
  /** The name of the site, or its address without `www`. */
  site: string;
  author: string;
  /** Days such as 2026-12-21, or empty. */
  published: string;
  kept: string;
  opened: string;
  read: string;
  /** The moment when someone asked for another one instead, or empty. */
  later: string;
  excerpt: string;
  language: string;
  letters: number;
  /** 0 when nobody knows. */
  minutes: number;
  state: PageState;
  why: Reason | undefined;
  /** The Markdown file with its text. */
  assetId: string;
  /** The first letter on the screen when it was last open. */
  place: number;
  loved: boolean;
  /** The address of the picture that stands for it. */
  coverFrom: string;
  cover: Picture | undefined;
  /** By their address on the site. */
  pictures: ReadonlyMap<string, Picture>;
  /** In the order of the text. */
  marks: readonly Mark[];
  sample: boolean;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const whole = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
const day = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Date.parse(value) > 0
    ? value
    : '';

const readPicture = ({ id, zoneId, payload }: CloudRecord): Picture => ({
  ...{ id, zoneId, assetId: text(payload.assetId), from: text(payload.from) },
  width: whole(payload.width) || 3,
  height: whole(payload.height) || 2,
});
const readMark = ({ id, zoneId, createdAt, payload }: CloudRecord): Mark => ({
  ...{ id, zoneId, pageId: text(payload.pageId) },
  day: day(payload.day) || createdAt.slice(0, 10),
  quote: text(payload.quote),
  thought: text(payload.thought),
  place: whole(payload.until) ? [whole(payload.place), whole(payload.until)] : undefined,
});

/** The newest first. A field that a newer version or another app wrote differently reads as empty. */
export function readPages(records: readonly CloudRecord[]): Page[] {
  const pictures = new Map<string, Map<string, Picture>>();
  const marks = new Map<string, Mark[]>();
  for (const record of records) {
    if (record.type === pictureType) {
      const picture = readPicture(record);
      const page = text(record.payload.pageId);
      if (!picture.assetId) continue;
      if (!pictures.has(page)) pictures.set(page, new Map());
      // Two devices may have fetched the same one.
      if (!pictures.get(page)!.has(picture.from)) pictures.get(page)!.set(picture.from, picture);
    } else if (record.type === markType) {
      const mark = readMark(record);
      if (mark.quote) marks.set(mark.pageId, [...(marks.get(mark.pageId) ?? []), mark]);
    }
  }
  const none = new Map<string, Picture>();
  return (
    records
      .filter(({ type }) => type === pageType)
      .map(({ id, zoneId, createdAt, payload }): Page => {
        const url = text(payload.url);
        const own = pictures.get(id) ?? none;
        const assetId = payload.mime === 'text/markdown' ? text(payload.assetId) : '';
        const letters = whole(payload.letters);
        const isKept = Boolean(assetId && letters);
        const coverFrom = text(payload.cover);
        return {
          ...{ id, zoneId, url, letters, coverFrom },
          title: text(payload.title) || hostOf(url),
          site: text(payload.site) || hostOf(url),
          author: text(payload.author),
          published: day(payload.published),
          kept: day(payload.kept) || createdAt.slice(0, 10),
          opened: day(payload.opened),
          read: day(payload.read),
          later: text(payload.later),
          excerpt: text(payload.excerpt),
          language: text(payload.language),
          minutes: isKept ? whole(payload.minutes) : 0,
          state: isKept ? 'kept' : payload.text === 'none' ? 'none' : 'waiting',
          why: isKept ? undefined : reasons.find((reason) => reason === payload.why),
          assetId: isKept ? assetId : '',
          place: Math.min(whole(payload.place), letters),
          loved: payload.loved === true,
          cover:
            own.get(coverFrom) ??
            [...own.values()].find(({ width, height }) => width / height > 0.6),
          pictures: own,
          marks: (marks.get(id) ?? []).sort(
            (a, b) => (a.place?.[0] ?? 0) - (b.place?.[0] ?? 0) || (a.id < b.id ? -1 : 1),
          ),
          sample: payload.sample === true,
        };
      })
      // Ids begin with the time they were made.
      .sort((a, b) => (b.kept + b.id > a.kept + a.id ? 1 : -1))
  );
}

/** How much of it was read, from 0 to 1. */
export const shareOf = ({ place, letters }: Pick<Page, 'place' | 'letters'>) =>
  letters ? place / letters : 0;
/** Whether someone is in the middle of it. A look at the first lines does not count. */
export const isBegun = (page: Page) => !page.read && shareOf(page) > 0.02;
/** The minutes that are still to read. 0 when nobody knows. */
export const minutesLeft = (page: Page) =>
  page.minutes && Math.max(1, Math.round(page.minutes * (1 - (page.read ? 0 : shareOf(page)))));

/** The page that has this address already. */
export function sameAddress(pages: readonly Page[], address: string) {
  const key = keyOf(address);
  return pages.find(({ url }) => keyOf(url) === key);
}

export const shows = ['unread', 'read', 'loved', 'marked'] as const;
export type Show = (typeof shows)[number];
/** The pages behind a chip. What was read lately stands first there. */
export function showing(pages: readonly Page[], show: Show) {
  if (show === 'unread') return pages.filter(({ read }) => !read);
  if (show === 'loved') return pages.filter(({ loved }) => loved);
  if (show === 'marked') return pages.filter(({ marks }) => marks.length);
  return pages
    .filter(({ read }) => read)
    .sort((a, b) => (a.read < b.read ? 1 : a.read > b.read ? -1 : 0));
}

/** Up to so many minutes. */
export const limits = [5, 10, 20] as const;
export type Limit = (typeof limits)[number];
export const fits = (pages: readonly Page[], minutes: number) =>
  pages.filter((page) => page.minutes && minutesLeft(page) <= minutes);
/** The limits that change something: one that shows as much as a smaller one is left out. */
export const limitsOf = (pages: readonly Page[]) =>
  limits.filter((limit, index) => {
    const { length } = fits(pages, limit);
    const smaller = index ? fits(pages, limits[index - 1]!).length : 0;
    return length > smaller && length < pages.filter(({ minutes }) => minutes).length;
  });

/** Small letters without accents, for a comparison. */
export const plain = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export interface Found {
  page: Page;
  /** The words around what was found, when it is not in the title. */
  line?: string;
}
/** The words around the first of these, in one line. */
function around(value: string, words: readonly string[]) {
  const small = plain(value);
  const at = Math.min(...words.map((word) => small.indexOf(word)).filter((index) => index >= 0));
  if (!Number.isFinite(at)) return undefined;
  // Letters that fall apart into several shift the place a little, which nobody sees here.
  const from = Math.max(0, at - 24);
  const start = from && value.slice(from).search(/[\s\p{P}]/u) + from + 1;
  const begin = start > at ? from : start;
  const piece = value
    .slice(begin, begin + 110)
    .replace(/\s+/g, ' ')
    .trim();
  return `${begin ? '… ' : ''}${piece}${begin + 110 < value.length ? ' …' : ''}`;
}
/** Every word has to be somewhere in a page. `textOf` gives the text of those that are on the device. */
export function findPages(
  pages: readonly Page[],
  query: string,
  textOf: (page: Page) => string | undefined = () => undefined,
): Found[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return pages.map((page) => ({ page }));
  const found: (Found & { rank: number })[] = [];
  for (const page of pages) {
    const front = plain(`${page.title} ${page.site} ${page.author} ${page.url}`);
    if (words.every((word) => front.includes(word))) {
      found.push({ page, rank: 0 });
      continue;
    }
    const marks = page.marks.flatMap(({ quote, thought }) => [quote, thought]);
    const parts = [...marks, page.excerpt, textOf(page) ?? ''];
    const all = plain([front, ...parts].join('\n'));
    if (!words.every((word) => all.includes(word))) continue;
    const line = parts.map((part) => around(part, words)).find(Boolean);
    found.push({ page, rank: 1, ...(line && { line }) });
  }
  return found.sort((a, b) => a.rank - b.rank);
}
