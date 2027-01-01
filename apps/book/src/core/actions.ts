import type { RecordStore, Write } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import type { Payload } from '@tupa/schemas';
import {
  bookType,
  entryType,
  fileType,
  type Book,
  type State,
  type BookFile,
  type Note,
} from './model';

/** Puts back what an action has changed. */
export type Undo = () => Promise<unknown>;

export interface NewCover {
  file: Blob;
  width: number;
  height: number;
  color: string;
}
export interface BookInput {
  title: string;
  author: string;
  pages?: number;
  /** A new picture, or `null` to go without one. Nothing leaves it as it is. */
  cover?: NewCover | null | undefined;
}

/** Sets the fields that say something and takes the others off. */
function patchOf(fields: Payload) {
  const patch: Payload = {};
  const unset: string[] = [];
  for (const [key, value] of Object.entries(fields))
    if (value === '' || value === 0 || value === false || value === null) unset.push(key);
    else patch[key] = value;
  return { patch, unset };
}
const update = (id: string, fields: Payload): Write => {
  const { patch, unset } = patchOf(fields);
  return { kind: 'update', id, patch, ...(unset.length ? { unset } : {}) };
};

const coverFields = ({ file, width, height, color }: NewCover) => ({
  payload: { cover: { width, height, color } },
  file,
});

export async function changeBook(store: RecordStore, book: Book, { cover, ...input }: BookInput) {
  const write = update(book.id, {
    ...{ title: input.title.trim(), author: input.author.trim() },
    ...(cover === null ? { assetId: '', cover: null } : {}),
  }) as Extract<Write, { kind: 'update' }>;
  if (cover) {
    const { payload, file } = coverFields(cover);
    Object.assign(write.patch, payload);
    write.file = file;
  }
  await store.write(book.zoneId, [write]);
}

export interface NoteInput {
  day: string;
  page: number;
  quote: string;
  thought: string;
  /** Where the quote stands in the file, so that it is marked there. */
  place?: readonly [number, number] | undefined;
}
const noteFields = ({ day, page, quote, thought, place }: NoteInput): Payload => ({
  ...{ day, page },
  ...(place && { place: place[0], until: place[1] }),
  ...{ quote: quote.trim(), thought: thought.trim() },
});

export async function addNote(store: RecordStore, book: Book, input: NoteInput): Promise<Undo> {
  const { patch } = patchOf({ bookId: book.id, ...noteFields(input) });
  const [id] = await store.write(book.zoneId, [
    { kind: 'create', type: entryType, payload: patch },
  ]);
  return () => store.write(book.zoneId, [{ kind: 'remove', id: id! }]);
}

export const changeNote = (
  store: RecordStore,
  { zoneId, id }: Note,
  { quote, thought }: Pick<NoteInput, 'quote' | 'thought'>,
) => store.write(zoneId, [update(id, { quote: quote.trim(), thought: thought.trim() })]);

export async function removeNote(store: RecordStore, { zoneId, id }: Note): Promise<Undo> {
  await store.write(zoneId, [{ kind: 'remove', id }]);
  return () => store.write(zoneId, [{ kind: 'restore', id }]);
}

/** Everything that was kept of a book, to paste it somewhere else. `page` says a number in words. */
export const notesText = (
  { title, author, notes }: Pick<Book, 'title' | 'author' | 'notes'>,
  page: (page: number) => string,
) =>
  [
    [title, author].filter(Boolean).join('\n'),
    ...notes.map(({ quote, thought, page: at }) =>
      [quote && `> ${quote.replaceAll('\n', '\n> ')}`, thought, at ? page(at) : '']
        .filter(Boolean)
        .join('\n\n'),
    ),
  ].join('\n\n');

/** Takes the book away with its file and what was written about it. */
export async function removeBook(store: RecordStore, book: Book): Promise<Undo> {
  const ids = [
    ...book.notes.filter(({ foreign }) => !foreign).map(({ id }) => id),
    book.file.id,
    book.id,
  ];
  await store.write(
    book.zoneId,
    ids.map((id) => ({ kind: 'remove', id })),
  );
  return () =>
    store.write(
      book.zoneId,
      ids.toReversed().map((id) => ({ kind: 'restore', id })),
    );
}

export interface FileInput {
  file: Blob;
  name: string;
  letters: number;
  pages: number;
}

/** Puts a file with its book. A book that has one gets the new one in its place. */
export async function attachFile(
  store: RecordStore,
  book: Pick<Book, 'id' | 'zoneId' | 'pages'> & { file?: BookFile },
  { file, name, letters, pages }: FileInput,
  now = new Date(),
) {
  const payload = { name, letters, opened: now.toISOString() };
  const before = book.file;
  await store.write(book.zoneId, [
    before
      ? // The same share of the book, because another edition counts other letters.
        {
          ...{ kind: 'update', id: before.id, file },
          patch: { ...payload, place: Math.floor((before.place / before.letters) * letters) },
        }
      : { kind: 'create', type: fileType, payload: { bookId: book.id, ...payload }, file },
    ...(book.pages === pages ? [] : [update(book.id, { pages })]),
  ]);
}

/** A new book out of its file. Returns its id. */
export async function addFile(
  store: RecordStore,
  { cover, title, author }: BookInput,
  file: FileInput,
  now?: Date,
) {
  const { pages } = file;
  const { patch } = patchOf({ title: title.trim(), author: author.trim(), pages });
  const picture = cover ? coverFields(cover) : undefined;
  const zoneId = store.getSnapshot().home!;
  const [id] = await store.write(zoneId, [
    {
      ...{ kind: 'create', type: bookType, payload: { ...patch, ...picture?.payload } },
      ...(picture && { file: picture.file }),
    },
  ]);
  try {
    await attachFile(store, { id: id!, zoneId, pages }, file, now);
  } catch (error) {
    await store.write(zoneId, [{ kind: 'remove', id: id! }]);
    throw error;
  }
  return id!;
}

/** For a book that was read on paper, or that someone wants to begin again. */
export const markBook = (store: RecordStore, { file }: Book, state: State) =>
  store.write(file.zoneId, [
    {
      ...{ kind: 'update', id: file.id },
      patch: { done: state === 'done', place: state === 'unread' ? 0 : file.place },
    },
  ]);

/** What the device remembers of a book that is open: where, when, and whether that is its end. */
export const savePlace = (
  store: RecordStore,
  { id, zoneId }: BookFile,
  place: number,
  done: boolean,
  now = new Date(),
) => {
  const day = today(undefined, now);
  const known = store.getSnapshot().records.find((record) => record.id === id)?.payload.days;
  const days = Array.isArray(known) ? known : [];
  return store.write(zoneId, [
    {
      ...{ kind: 'update', id },
      patch: {
        ...{ place, done, opened: now.toISOString() },
        // The days on which someone read, for what counts them. A little over a year is enough.
        ...(!days.includes(day) && { days: [...days, day].slice(-400) }),
      },
    },
  ]);
};
