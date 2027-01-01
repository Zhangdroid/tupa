/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import type { CloudRecord, Payload } from '@tupa/schemas';
import { serverStore } from '@tupa/app-web/records/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  addFile,
  addNote,
  attachFile,
  changeBook,
  changeNote,
  markBook,
  notesText,
  removeBook,
  removeNote,
  savePlace,
} from './actions';
import { app } from './app';
import { greet } from './greeting';
import { cloths, contrast, inkOn } from './look';
import {
  bookType,
  current,
  entryType,
  fileType,
  findBooks,
  inOrderOf,
  passageType,
  progress,
  readBooks,
  sameBook,
  stateOf,
  types,
} from './model';
import { addSamples, hasSamples, removeSamples } from './samples';

const books = (store: RecordStore) => readBooks(store.getSnapshot().records);
beforeEach(() => {
  // The files of the examples lie in the site.
  vi.stubGlobal('fetch', async (path: string) => {
    const file = path.replace('/book/', '../../public/');
    return new Response(readFileSync(new URL(file, import.meta.url)));
  });
});
afterEach(() => vi.unstubAllGlobals());

const input = { title: ' Emma ', author: 'Jane Austen' };
const file = (letters = 47_400) => ({
  file: new Blob(['Emma']),
  name: 'emma.txt',
  ...{ letters, pages: letters / 100 },
});
const at = (day: number, hour = 12) => new Date(Date.UTC(2026, 11, day, hour));

// The server is stricter than memory. An edit it refuses would keep everything from syncing.
describe.each([
  ['memory', async () => memoryStore()],
  [
    'server',
    () => serverStore({ directory: bookType, personal: app.personal, app: 'book', types }),
  ],
] as const)('books in %s', (_, open) => {
  it('marks a book as read or not started, and orders the shelf', async () => {
    const store = await open();
    await addFile(store, { title: 'The 10th Man', author: 'Zoe Bell' }, file(), at(1));
    await addFile(store, { title: '“The 9th Hour”', author: '' }, file(), at(2));
    await addFile(store, input, file(), at(3));
    const [emma] = books(store);
    await savePlace(store, emma!.file, 4_700, false, at(4));
    const state = () => stateOf(books(store)[0]!);
    expect(state()).toBe('reading');
    await markBook(store, books(store)[0]!, 'done');
    expect(state()).toBe('done');
    await markBook(store, books(store)[0]!, 'reading');
    expect(books(store)[0]).toMatchObject({ page: 48, file: { done: false } });
    await markBook(store, books(store)[0]!, 'unread');
    expect(state()).toBe('unread');
    const by = (order: 'opened' | 'title' | 'author') =>
      inOrderOf(books(store), order, 'en').map(({ title }) => title);
    expect(by('opened')).toEqual(['Emma', '“The 9th Hour”', 'The 10th Man']);
    expect(by('title')).toEqual(['Emma', '“The 9th Hour”', 'The 10th Man']);
    expect(by('author')).toEqual(['Emma', 'The 10th Man', '“The 9th Hour”']);
  });
  it('puts a file on the shelf and remembers where someone is', async () => {
    const store = await open();
    await addFile(store, input, file(), at(1));
    const [book] = books(store);
    expect(book).toMatchObject({ title: 'Emma', author: 'Jane Austen', pages: 474, page: 0 });
    expect(book!.file).toMatchObject({ name: 'emma.txt', place: 0, done: false });
    expect(progress(book!)).toBe(0);
    await savePlace(store, book!.file, 4_700, false, at(2));
    expect(books(store)[0]).toMatchObject({ page: 48 });
    expect(progress(books(store)[0]!)).toBeCloseTo(0.099, 2);
    await savePlace(store, book!.file, 47_000, true, at(3));
    expect(progress(books(store)[0]!)).toBe(1);
    const { records } = store.getSnapshot();
    expect(records.find(({ id }) => id === book!.file.id)!.payload.days).toEqual([
      '2026-12-02',
      '2026-12-03',
    ]);
    // Whoever turns back to the first page reads it again.
    await savePlace(store, book!.file, 0, false, at(4));
    expect(progress(books(store)[0]!)).toBe(0);
    await store.sync();
  });

  it('puts the book that was open last first', async () => {
    const store = await open();
    await addFile(store, { ...input, title: 'One' }, file(), at(1));
    await addFile(store, { ...input, title: 'Two' }, file(), at(2));
    expect(books(store).map(({ title }) => title)).toEqual(['Two', 'One']);
    await savePlace(store, books(store)[1]!.file, 900, false, at(3));
    expect(books(store).map(({ title }) => title)).toEqual(['One', 'Two']);
    await store.sync();
  });

  it('keeps the share of the book when another file takes its place', async () => {
    const store = await open();
    await addFile(store, input, file(), at(1));
    await savePlace(store, books(store)[0]!.file, 23_700, false);
    await attachFile(store, books(store)[0]!, { ...file(94_800), pages: 500 });
    expect(books(store)[0]).toMatchObject({ pages: 500, file: { place: 47_400 } });
    await store.sync();
  });

  it('keeps lines and thoughts, changes them and brings them back', async () => {
    const store = await open();
    await addFile(store, input, file(), at(1));
    const undo = await addNote(store, books(store)[0]!, {
      ...{ day: '2026-12-02', page: 3, quote: 'Badly done!', thought: '', place: [240, 251] },
    });
    const note = () => books(store)[0]!.notes[0];
    expect(note()).toMatchObject({ quote: 'Badly done!', place: [240, 251], page: 3 });
    await changeNote(store, note()!, { quote: 'Badly done!', thought: ' Poor Miss Bates. ' });
    expect(note()).toMatchObject({ thought: 'Poor Miss Bates.', place: [240, 251], page: 3 });
    const back = await removeNote(store, note()!);
    expect(note()).toBeUndefined();
    await back();
    expect(note()).toBeDefined();
    await undo();
    expect(note()).toBeUndefined();
    await store.sync();
  });

  it('changes the facts of a book and takes a cover off', async () => {
    const store = await open();
    const cover = { file: new Blob(['x']), width: 200, height: 300, color: '#336699' };
    await addFile(store, { ...input, cover }, file(), at(1));
    expect(books(store)[0]!.cover).toMatchObject({ width: 200, color: '#336699' });
    await changeBook(store, books(store)[0]!, { title: 'Emma!', author: '', cover: null });
    expect(books(store)[0]).toMatchObject({ title: 'Emma!', author: '' });
    expect(books(store)[0]!.cover).toBeUndefined();
    await store.sync();
  });

  it('takes a book away with everything of it, and brings all of it back', async () => {
    const store = await open();
    await addFile(store, input, file(), at(1));
    await addNote(store, books(store)[0]!, {
      ...{ day: '2026-12-02', page: 3, quote: 'Badly done!', thought: '' },
    });
    const undo = await removeBook(store, books(store)[0]!);
    expect(store.getSnapshot().records).toEqual([]);
    await undo();
    expect(books(store)[0]).toMatchObject({ title: 'Emma', file: { letters: 47_400 } });
    expect(books(store)[0]!.notes).toHaveLength(1);
    await store.sync();
  });

  it.each(['en', 'zh-Hans'])('fills with examples in %s that all open', async (locale) => {
    const store = await open();
    await addFile(store, input, file(), at(1));
    expect(hasSamples(store)).toBe(false);
    await addSamples(store, locale);
    expect(hasSamples(store)).toBe(true);
    const samples = books(store).filter(({ sample }) => sample);
    expect(samples.length).toBeGreaterThan(3);
    for (const { file, cover, pages } of samples) {
      expect(file.letters).toBeGreaterThan(0);
      expect(cover).toBeDefined();
      expect(pages).toBeGreaterThan(0);
    }
    expect(current(books(store))!.page).toBeGreaterThan(0);
    await store.sync();
    await removeSamples(store);
    expect(books(store).map(({ title }) => title)).toEqual(['Emma']);
    await store.sync();
  });
});

it('reads what others wrote, and leaves out what it does not know', async () => {
  const record = (type: string, id: string, payload: Payload) =>
    ({ id, type, payload, zoneId: 'z' }) as unknown as CloudRecord;
  const all = readBooks([
    record(fileType, 'x', { bookId: 'b', assetId: 'a', letters: 900, place: 'first' }),
    // Nobody can read a book that is only a name.
    record(bookType, 'n', { title: 'Kitchen' }),
    record(bookType, 'b', { title: 'Dune', pages: 'many', cover: 7, state: 'reading' }),
    record(passageType, 'h', { highlight: { bookId: 'b', page: 8, excerpt: 'Fear' } }),
    // The first version of this app noted pages by hand.
    record(entryType, 'e', { bookId: 'b', day: '2026-12-01', page: 12 }),
    record(entryType, 'f', { bookId: 'gone', quote: 'Lost' }),
  ]);
  const [book] = all;
  expect(book).toMatchObject({ title: 'Dune', pages: 0, page: 0 });
  expect(all).toHaveLength(1);
  expect(book!.notes).toMatchObject([{ quote: 'Fear', foreign: true }]);
});

it('finds books by title, author and notes', async () => {
  const store = memoryStore();
  await addFile(store, { title: 'Le Petit Prince', author: 'Saint-Exupéry' }, file());
  await addNote(store, books(store)[0]!, {
    ...{ day: '2026-12-02', page: 3, quote: 'On ne voit bien qu’avec le cœur.', thought: '' },
  });
  const all = books(store);
  expect(findBooks(all, 'saintexupery')).toHaveLength(1);
  expect(findBooks(all, 'petit saint')[0]!.line).toBeUndefined();
  expect(findBooks(all, 'voit bien')[0]!.line).toContain('voit bien');
  expect(findBooks(all, 'dune')).toEqual([]);
  expect(sameBook(all, 'le petit prince!', '')).toBeDefined();
  expect(sameBook(all, 'le petit prince', 'Someone else')).toBeUndefined();
});

it('says something true about the book to go on with', async () => {
  const store = memoryStore();
  await addFile(store, input, file(), at(1));
  const say = (now: Date) => greet(books(store), now).text;
  expect(say(at(1))).toBe('begin');
  const go = (place: number, done = false) =>
    savePlace(store, books(store)[0]!.file, place, done, at(2));
  await go(20_000);
  expect(say(at(3))).toBe('at');
  expect(say(at(12))).toBe('back');
  await go(46_500);
  expect(greet(books(store), at(3))).toMatchObject({ text: 'near', values: { left: 8 } });
  await go(47_300, true);
  expect(say(at(3))).toBe('done');
  // The next one is offered as soon as there is one.
  await addFile(store, { ...input, title: 'Persuasion' }, file(), at(1));
  expect(greet(books(store), at(3))).toMatchObject({
    text: 'begin',
    book: { title: 'Persuasion' },
  });
});

it('prints titles that can be read on every cloth', () => {
  for (const cloth of cloths) expect(contrast(cloth, inkOn(cloth))).toBeGreaterThan(4.5);
});

it('writes the notes of a book for another place', () => {
  const note = { id: 'n', zoneId: 'z', day: '', foreign: false };
  expect(
    notesText(
      {
        ...{ title: 'Emma', author: 'Jane Austen' },
        notes: [
          { ...note, page: 3, quote: 'Badly done!', thought: 'Poor Miss Bates.' },
          { ...note, page: 0, quote: '', thought: 'Read it again.' },
        ],
      },
      (page) => `Page ${page}`,
    ),
  ).toBe('Emma\nJane Austen\n\n> Badly done!\n\nPoor Miss Bates.\n\nPage 3\n\nRead it again.');
});
