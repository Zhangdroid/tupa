/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import { serverStore } from '@tupa/app-web/records/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Article } from '../page/article';
import { read } from '../page/markdown';
import {
  addMark,
  keep,
  putPicture,
  putReason,
  putText,
  putWhole,
  removePage,
  rename,
  savePlace,
  setRead,
} from './actions';
import { readFileSync } from 'node:fs';
import { addressesIn, addressesInFile, cleanAddress, keyOf, nameOf } from './address';
import { app } from './app';
import { greet } from './greeting';
import { findPages, isBegun, limitsOf, minutesLeft, readPages, showing, type Page } from './model';
import { addSamples, hasSamples, removeSamples, sampleFiles } from './samples';

const day = '2026-12-24';
const pages = (store: RecordStore) => readPages(store.getSnapshot().records);
const article = (words: string, more: Partial<Article> = {}): Article => ({
  ...{ title: 'A walk', site: 'The Daily', author: 'Mia', published: '2026-12-01', language: 'en' },
  ...{ excerpt: 'Slowly.', cover: 'https://a.example/1.jpg', minutes: 8 },
  ...{ blocks: read(words), letters: read(words).length ? words.length : 0 },
  ...more,
});

beforeEach(() => {
  vi.stubGlobal('fetch', async (address: string) => {
    const file = new URL(`../../public/samples/${address.split('/').at(-1)}`, import.meta.url);
    return new Response(new Uint8Array(await readFile(file)));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('addresses', () => {
  it('takes off what only counts visitors', () => {
    expect(cleanAddress(' https://a.example/x?id=3&utm_source=mail&fbclid=1#top ')).toBe(
      'https://a.example/x?id=3',
    );
    expect(cleanAddress('https://a.example/x?q=a%20b')).toBe('https://a.example/x?q=a%20b');
    for (const bad of [
      'javascript:alert(1)',
      'https://localhost/',
      'https://a:b@c.example/',
      'walk',
    ])
      expect(cleanAddress(bad)).toBeUndefined();
  });
  it('knows the same page again', () => {
    expect(keyOf('http://www.a.example/x/')).toBe(keyOf('https://m.a.example/x'));
    expect(keyOf('https://a.example/x?p=1')).not.toBe(keyOf('https://a.example/x?p=2'));
  });
  it('finds every address in a text', () => {
    expect(
      addressesIn(
        '看这个：https://a.example/walk，还有（https://b.example/x_(y)）。https://a.example/walk/',
      ),
    ).toEqual(['https://a.example/walk', 'https://b.example/x_(y)']);
    expect(addressesIn('example.com/walk')).toEqual(['https://example.com/walk']);
    expect(addressesIn('I walked home. Then I slept.')).toEqual([]);
  });
});

// The server is stricter than memory. An edit it refuses would keep everything from syncing.
describe.each([
  ['memory', async () => memoryStore()],
  [
    'server',
    () =>
      serverStore({
        directory: app.directory,
        app: 'clip',
        types: app.types,
        personal: app.personal,
      }),
  ],
])('%s', (name, open) => {
  const settled = async (store: RecordStore) => {
    await store.sync();
    if (name === 'server')
      expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  };

  it('keeps a page once, then its text, its pictures and its marks', async () => {
    const store = await open();
    const first = await keep(store, ['https://a.example/1', 'https://b.example/2'], day);
    expect(first.added).toHaveLength(2);
    expect(pages(store).map(({ url, state }) => [url, state])).toEqual([
      ['https://a.example/1', 'waiting'],
      ['https://b.example/2', 'waiting'],
    ]);
    const again = await keep(store, ['http://www.a.example/1/'], day);
    expect([again.added.length, again.known[0]?.id]).toEqual([0, first.added[0]]);

    const [one, two] = pages(store) as [Page, Page];
    await putText(store, one, article('The harbour is quiet today and the boats sleep.'));
    await putReason(store, two, 'closed');
    await putPicture(store, one, {
      ...{
        file: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])]),
        from: 'https://a.example/1.jpg',
      },
      ...{ width: 1200, height: 800 },
    });
    await settled(store);
    const [kept, link] = pages(store) as [Page, Page];
    expect(kept).toMatchObject({ state: 'kept', title: 'A walk', minutes: 8, author: 'Mia' });
    expect(kept.cover?.width).toBe(1200);
    expect(await (await store.file(kept.zoneId, kept.assetId))?.text()).toContain('harbour');
    expect(link).toMatchObject({ state: 'none', why: 'closed', title: 'b.example 2' });

    await addMark(store, kept, { quote: 'harbour', thought: 'Go there', place: [4, 11] }, day);
    const all = 'The harbour is quiet today and the boats sleep.';
    const undo = await addMark(
      store,
      pages(store)[0]!,
      { quote: 'our is quiet', thought: '', place: [8, 20] },
      day,
      (from, until) => all.slice(from, until),
    );
    expect(pages(store)[0]!.marks).toMatchObject([
      { quote: 'harbour is quiet', thought: 'Go there', place: [4, 20] },
    ]);
    await undo();
    expect(pages(store)[0]!.marks.map(({ quote }) => quote)).toEqual(['harbour']);

    const back = await removePage(store, pages(store)[0]!);
    expect(store.getSnapshot().records).toHaveLength(1);
    await back();
    await settled(store);
    expect(pages(store)[0]).toMatchObject({ state: 'kept', marks: [{ quote: 'harbour' }] });
    await store.close();
  });

  it('keeps the place, and gives it back with undo', async () => {
    const store = await open();
    await keep(store, ['https://a.example/1'], day);
    await rename(store, pages(store)[0]!, ' My walk ');
    await putText(store, pages(store)[0]!, article('x'.repeat(1000)));
    await savePlace(store, pages(store)[0]!, 500, day);
    const [page] = pages(store) as [Page];
    expect([page.title, isBegun(page), minutesLeft(page)]).toEqual(['My walk', true, 4]);
    const undo = await setRead(store, page, day);
    expect(showing(pages(store), 'unread')).toEqual([]);
    expect(showing(pages(store), 'read')).toHaveLength(1);
    await undo();
    expect(pages(store)[0]).toMatchObject({ read: '', place: 500 });
    // Whoever puts it back on the list later wants to read it again.
    await setRead(store, pages(store)[0]!, day);
    await setRead(store, pages(store)[0]!, '');
    expect(pages(store)[0]).toMatchObject({ read: '', place: 0 });
    await settled(store);
    await store.close();
  });

  it.each(['en', 'zh-Hans'])('takes out only the samples in %s', async (locale) => {
    const store = await open();
    await keep(store, ['https://a.example/1'], day);
    await addSamples(store, locale);
    await settled(store);
    expect(hasSamples(store)).toBe(true);
    const kept = pages(store).filter(({ state }) => state === 'kept');
    // A picture in the text that has no file would be a hole.
    for (const page of kept)
      for (const block of read(await (await store.file(page.zoneId, page.assetId))!.text()))
        if (block.kind === 'picture') expect(page.pictures.has(block.src)).toBe(true);
    await removeSamples(store);
    await settled(store);
    expect(store.getSnapshot().records.map(({ payload }) => payload.url)).toEqual([
      'https://a.example/1',
    ]);
    await store.close();
  });
});

describe('what to read now', () => {
  const open = async () => {
    const store = memoryStore();
    await addSamples(store, 'en', new Date(`${day}T12:00:00`));
    return pages(store);
  };
  it('puts the page in front that was begun, then one that fits the hour', async () => {
    const all = await open();
    expect(sampleFiles.length).toBeGreaterThan(10);
    const begun = greet(all, day, 9);
    expect([begun.text, begun.page?.site]).toEqual(['left', 'The Harbour Almanac']);
    const rest = all.filter(({ id }) => id !== begun.page!.id);
    expect(greet(rest, day, 8).text).toBe('shorts');
    expect(greet(rest, day, 15)).toMatchObject({ text: 'waited', page: { site: 'Lanterns' } });
    expect(greet(rest, day, 21)).toMatchObject({ text: 'long', values: { minutes: 10 } });
    expect(
      greet(
        all.filter(({ read }) => read),
        day,
        21,
      ).text,
    ).toBe('done');
    expect(greet([], day, 21).text).toBe('clear');
  });
  it('lets a page rest that someone did not want now', async () => {
    const all = await open();
    const first = greet(all, day, 9).page!;
    const rested = all.map((page) =>
      page.id === first.id ? { ...page, later: `${day}T09:00:00.000Z` } : page,
    );
    expect(greet(rested, day, 9).page?.id).not.toBe(first.id);
    const none = rested.map((page) => ({ ...page, later: page.later || `${day}T10:00:00.000Z` }));
    expect(greet(none, day, 9).page?.id).toBe(first.id);
  });
  it('offers only lengths that change something', async () => {
    const all = await open();
    expect(limitsOf(all)).toEqual([5]);
    expect(limitsOf([])).toEqual([]);
  });
  it('puts the whole text in the place of its beginning and finds the marks again', async () => {
    const store = memoryStore();
    await keep(store, ['https://a.example/walk-in-the-fog'], day);
    expect(pages(store)[0]!.title).toBe('Walk in the fog');
    const long = `Before. ${'Nobody saw the fog come in from the sea. '.repeat(12)}A bell rang twice.`;
    await putText(store, pages(store)[0]!, article(long.slice(8, 300)));
    const mark = { quote: 'the fog come in', thought: '', place: [11, 26] as const };
    await addMark(store, pages(store)[0]!, mark, day);
    await putWhole(store, pages(store)[0]!, article(long));
    const page = pages(store)[0]!;
    expect(page.letters).toBeGreaterThan(400);
    expect(long.slice(...page.marks[0]!.place!)).toBe(mark.quote);
  });
  it.each([
    ['https://a.example/2026/walk-in-the_fog.html', 'Walk in the fog'],
    ['https://www.arxiv.example/pdf/2401.01234', 'arxiv.example 2401.01234'],
    ['https://a.example/p/9f86d081884c7d659a2feaa0', 'a.example'],
    ['https://a.example/', 'a.example'],
  ])('names a page that has not told its own title: %s', (address, name) => {
    expect(nameOf(address)).toBe(name);
  });
  it('finds a page by its title, a mark or its text', async () => {
    const all = await open();
    expect(findPages(all, 'TIDE tables').map(({ page }) => page.site)).toEqual([
      'The Harbour Almanac',
    ]);
    expect(findPages(all, 'grandpa')[0]?.line).toContain('Grandpa');
    const found = findPages(all, 'slack water', (page) =>
      page.site === 'The Harbour Almanac' ? 'It is called slack water. Nobody comes.' : undefined,
    );
    expect(found).toMatchObject([{ line: 'It is called slack water. Nobody comes.' }]);
    expect(findPages(all, 'zebra')).toEqual([]);
  });
});

describe('a list from another app', () => {
  it('is read from the bookmarks of a browser', () => {
    const file = new URL('../../flows/media/bookmarks.html', import.meta.url);
    expect(addressesInFile(readFileSync(file, 'utf8'), 'bookmarks.html')).toEqual([
      'https://news.example.com/the-last-ferry?a=1&b=2',
      'https://food.example.org/slow-bread',
      'https://news.example.com/a-street-without-cars',
    ]);
  });
  it('is read from a table, also with a comma in an address', () => {
    const table = [
      'title,url,time_added,tags,status',
      'Slow bread,https://food.example.org/slow-bread,1690000000,,unread',
      '"Boats, and more","https://example.com/a,b",1690000001,sea|slow,archive',
    ].join('\r\n');
    expect(addressesInFile(table, 'part_000000.CSV')).toEqual([
      'https://food.example.org/slow-bread',
      'https://example.com/a,b',
    ]);
  });
});
