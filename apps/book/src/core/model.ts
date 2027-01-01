import type { CloudRecord } from '@tupa/schemas';
import { appDeclaration } from '@tupa/schemas/apps';
import { isDay } from './day';
import declared from '../../shared/types.json';

/** Books are the ones that every app knows, so a note can show one and a trip can take one along. */
export const bookType = 'tupa.book';
/** What someone wanted to keep of a book: a line of it, a thought, or both. */
export const entryType = 'app.book.entry';
/** A passage that another app or an assistant has kept from a book. */
export const passageType = 'tupa.highlight';
/** The file of a book. It is kept as it was, beside the place where someone is. */
export const fileType = 'app.book.file';
/** Which fields mean something to search and to an assistant. */
export const { types } = appDeclaration.parse({
  version: 2,
  appId: 'app.book',
  types: declared,
});

export interface CoverPicture {
  assetId: string;
  width: number;
  height: number;
  /** Stands in while the picture loads. */
  color: string;
}
export interface BookFile {
  id: string;
  zoneId: string;
  assetId: string;
  /** As it was called on the device. */
  name: string;
  /** How many letters it has, to tell a place from a page. */
  letters: number;
  /** The first letter on the screen when it was last open. */
  place: number;
  /** The last page is on the screen. */
  done: boolean;
  /** When it was last open, or empty. */
  opened: string;
}
export interface Book {
  id: string;
  zoneId: string;
  title: string;
  /** Without what stands after a colon, for a narrow place. */
  short: string;
  author: string;
  /** 0 when nobody has said it. */
  pages: number;
  /** The year when it first came out, or 0. */
  year: number;
  cover?: CoverPicture;
  /** The page of the file, or 0 before it was open. */
  page: number;
  /** What was kept of it, in the order of reading. */
  notes: Note[];
  file: BookFile;
  sample: boolean;
}
export interface Note {
  id: string;
  zoneId: string;
  day: string;
  page: number;
  quote: string;
  thought: string;
  /** The letters of the file that the quote stands on, from the first up to the one after the last. */
  place?: [number, number];
  /** It was kept by another app, so it is only shown here. */
  foreign: boolean;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const whole = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
const day = (value: unknown) => (typeof value === 'string' && isDay(value) ? value : '');
const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const hex = /^#[0-9a-f]{6}$/i;

/** “Walden; or, Life in the Woods” is “Walden” where there is little room. */
export const shortTitle = (title: string) =>
  title.split(/\s*[:：;；—–(（]\s*|\s+-\s+/)[0]!.trim() || title;

/** Along the book. Notes without a place keep the order in which they were made. */
const inOrder = (a: Note, b: Note) =>
  (a.place?.[0] ?? Infinity) - (b.place?.[0] ?? Infinity) || (a.day + a.id < b.day + b.id ? -1 : 1);

function readNote({ id, zoneId, type, payload }: CloudRecord): [string, Note] {
  if (type === passageType) {
    const kept = object(payload.highlight);
    return [
      text(kept.bookId),
      {
        ...{ id, zoneId, day: '', thought: '', foreign: true },
        ...{ page: whole(kept.page), quote: text(kept.excerpt) },
      },
    ];
  }
  return [
    text(payload.bookId),
    {
      ...{ id, zoneId, foreign: false },
      ...{ day: day(payload.day), page: whole(payload.page) },
      ...{ quote: text(payload.quote), thought: text(payload.thought) },
      ...(whole(payload.until) && { place: [whole(payload.place), whole(payload.until)] }),
    },
  ];
}

function readFile({ id, zoneId, payload }: CloudRecord): BookFile {
  const [letters, place] = [whole(payload.letters), whole(payload.place)];
  return {
    ...{ id, zoneId, assetId: text(payload.assetId), name: text(payload.name) },
    ...{ letters, place: Math.min(place, Math.max(0, letters - 1)) },
    ...{ done: payload.done === true, opened: text(payload.opened) },
  };
}

function readCover(payload: CloudRecord['payload']): CoverPicture | undefined {
  const { width, height, color } = object(payload.cover);
  const assetId = text(payload.assetId);
  if (!assetId) return undefined;
  return {
    assetId,
    // Another app may keep only the file. Most covers are two by three.
    width: whole(width) || 200,
    height: whole(height) || 300,
    color: typeof color === 'string' && hex.test(color) ? color : '#355a50',
  };
}

/** What any app may know of a book. */
export type Named = Pick<Book, 'id' | 'zoneId' | 'title' | 'author' | 'year' | 'pages' | 'cover'>;
function readNamed({ id, zoneId, payload }: CloudRecord): Named {
  const cover = readCover(payload);
  return {
    ...{ id, zoneId, title: text(payload.title) || '…', author: text(payload.author) },
    ...{ year: whole(payload.year), pages: whole(payload.pages), ...(cover && { cover }) },
  };
}
/** A book that a note or another app leads to, and that has no file here. */
export function namedBook(records: readonly CloudRecord[], id: string) {
  const record = records.find((one) => one.id === id && one.type === bookType);
  return record && readNamed(record);
}

/**
 * The books that can be read, the one that was open last first. Another app may know a book by name
 * only, and that one has no place on a shelf where every cover opens. A field that a newer version or another app wrote
 * differently reads as if it were not there.
 */
export function readBooks(records: readonly CloudRecord[]): Book[] {
  const notes = new Map<string, Note[]>();
  const files = new Map(
    records
      .filter(({ type }) => type === fileType)
      .map((record) => [text(record.payload.bookId), readFile(record)] as const)
      .filter(([, { assetId, letters }]) => assetId && letters),
  );
  for (const record of records) {
    if (record.type !== entryType && record.type !== passageType) continue;
    const [book, note] = readNote(record);
    // The first version of this app also kept a page alone.
    if (!note.quote && !note.thought) continue;
    notes.set(book, [...(notes.get(book) ?? []), note]);
  }
  return records
    .flatMap((record): Book[] => {
      const { id, type, payload } = record;
      const file = type === bookType && files.get(id);
      if (!file) return [];
      const named = readNamed(record);
      const { pages } = named;
      const book = {
        ...named,
        short: shortTitle(named.title),
        file,
        page: pages && wasOpen(file) ? pageAt(pages, file.letters, file.place) : 0,
        notes: (notes.get(id) ?? []).sort(inOrder),
        sample: payload.sample === true,
      };
      return [book];
    })
    .sort((a, b) => (keyOf(a) > keyOf(b) ? -1 : 1));
}
const wasOpen = ({ place, done }: BookFile) => place > 0 || done;
const keyOf = ({ id, file }: Book) => `${file.opened} ${id}`;

/** The printed page on which a letter of the file stands. */
export const pageAt = (pages: number, letters: number, place: number) =>
  Math.max(1, Math.min(pages, Math.floor((place / letters) * pages) + 1));

/** How much of a book has been read, from 0 to 1. */
export const progress = ({ file }: Book) =>
  file.done ? 1 : Math.min(0.99, file.place / file.letters);

/** Where someone stands with a book. */
export const states = ['unread', 'reading', 'done'] as const;
export type State = (typeof states)[number];
export const isState = (value: unknown): value is State => states.includes(value as State);
export const stateOf = ({ file, page }: Pick<Book, 'file' | 'page'>): State =>
  file.done ? 'done' : page ? 'reading' : 'unread';

/** What a shelf goes by. The last one read stands first unless someone wants it otherwise. */
export const orders = ['opened', 'title', 'author'] as const;
export type Order = (typeof orders)[number];
/** `books` come with the last one read first. A book whose author nobody knows goes to the end. */
export function inOrderOf(books: readonly Book[], order: Order, locale: string): readonly Book[] {
  if (order === 'opened') return books;
  const { compare } = new Intl.Collator(locale, { numeric: true, ignorePunctuation: true });
  const byTitle = (a: Book, b: Book) => compare(a.title, b.title);
  if (order === 'title') return books.toSorted(byTitle);
  return books.toSorted(
    (a, b) => Number(!a.author) - Number(!b.author) || compare(a.author, b.author) || byTitle(a, b),
  );
}

/** The book to go on with: the last one that is not at its end, or else a new one. */
export const current = (books: readonly Book[]) => {
  const open = books.filter(({ file }) => !file.done);
  return open.find((book) => book.page) ?? open[0];
};

/** Letters without accents and signs, so that “dune” finds “Dune!” and “saint exupery” finds him. */
const plain = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .toLowerCase()
    .trim();
/** By title and author, or by what was written about it. `line` is the note that fits. */
export function findBooks(books: readonly Book[], query: string) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const fits = (text: string) => {
    const own = plain(text);
    return words.every((word) => own.includes(word));
  };
  return books.flatMap((book): { book: Book; line?: string }[] => {
    if (fits(`${book.title} ${book.author}`)) return [{ book }];
    const line = book.notes.flatMap(({ quote, thought }) => [quote, thought]).find(fits);
    return line ? [{ book, line: around(line, words[0]!) }] : [];
  });
}
/** The part of a long note where this word stands. The whole of it is one tap away. */
function around(text: string, word: string) {
  if (text.length <= 60) return text;
  const at = Math.max(0, plain(text).indexOf(word) - 20);
  return `${at ? '…' : ''}${text.slice(at, at + 56).trim()}…`;
}
/** The book that is there already under this title. */
export const sameBook = (books: readonly Book[], title: string, author: string) =>
  books.find(
    (book) =>
      plain(book.title) === plain(title) &&
      (!author || !book.author || plain(book.author) === plain(author)),
  );
