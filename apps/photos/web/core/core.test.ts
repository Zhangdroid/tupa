/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import { serverStore } from '@tupa/app-web/records/testing';
import type { CloudRecord } from '@tupa/schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { addFiles, placePhotos, removePhotos, savePhoto, setFavorite, setView } from './actions';
import {
  addToAlbum,
  createAlbum,
  readAlbums,
  removeAlbum,
  renameAlbum,
  takeFromAlbum,
} from './albums';
import { app } from './app';
import { chaptersOf, greet } from './chapters';
import { directory, readPhotos, readTrips, type Photo } from './model';
import { addSamples, addSampleTrips, hasSamples, removeSamples } from './samples';
import { find, known } from './search';
import { layOut } from './wall';

const photos = (store: RecordStore) => readPhotos(store.getSnapshot().records);
const zone = 'Europe/Berlin';
beforeEach(() => {
  // The pictures of the examples lie in the site.
  vi.stubGlobal('fetch', async (path: string) => {
    const file = path.replace('/photos/', '../../public/');
    return new Response(readFileSync(new URL(file, import.meta.url)));
  });
});
afterEach(() => vi.unstubAllGlobals());

// The server is stricter than memory. An edit it refuses would keep everything from syncing.
describe.each([
  ['memory', async () => memoryStore()],
  ['server', () => serverStore({ directory, personal: app.personal })],
])('%s', (name, open) => {
  const settled = async (store: RecordStore) => {
    await store.sync();
    if (name === 'server')
      expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  };
  it('turns and cuts a photo without touching its file', async () => {
    const store = await open();
    await settled(store);
    await addFiles(store, [{ name: 'IMG_1.JPG', file: new Blob(['\xff\xd8\xff']) }]);
    const one = () => photos(store)[0]!;
    const { assetId } = one();
    const view = { turn: 1, x: 0, y: 0.25, width: 1, height: 0.5, ratio: 1.5 } as const;
    const undo = await setView(store, one(), view);
    expect(one()).toMatchObject({ assetId, view, ratio: 1.5 });
    await undo();
    expect(one().view).toBeUndefined();
    await settled(store);
  });
  it('edits, marks, deletes and brings back', async () => {
    const store = await open();
    await settled(store);
    await addFiles(store, [{ name: 'IMG_1.JPG', file: new Blob(['\xff\xd8\xff']) }]);
    const one = () => photos(store)[0]!;
    // The name of a file is no caption.
    expect(one()).toMatchObject({ caption: '', time: '', favorite: false });
    const input = { caption: ' Snow ', day: '2026-01-02', time: '09:30' };
    await savePhoto(store, one(), input, zone);
    expect(one()).toMatchObject({ caption: 'Snow', takenAt: '2026-01-02T09:30:00+01:00' });
    const kyoto = { latitude: 35, longitude: 135.8, timeZone: 'Asia/Tokyo' };
    await savePhoto(store, one(), { ...input, place: kyoto }, zone);
    expect(one()).toMatchObject({ takenAt: '2026-01-02T09:30:00+09:00' });
    expect(one().place).toEqual({ latitude: 35, longitude: 135.8 });
    await savePhoto(store, one(), { ...input, caption: '', time: '10:00', place: null }, zone);
    expect(one()).toMatchObject({ caption: '', takenAt: '2026-01-02T10:00:00+09:00' });
    expect(one().place).toBeUndefined();
    await setFavorite(store, [one()], true);
    expect(one().favorite).toBe(true);
    await setFavorite(store, [one()], false);
    const back = await removePhotos(store, [one()]);
    expect(photos(store)).toEqual([]);
    await back();
    await settled(store);
    expect(one().favorite).toBe(false);
    await store.close();
  });
  it('puts photos into albums and leaves them on the wall', async () => {
    const store = await open();
    await settled(store);
    const files = ['a.jpg', 'b.jpg', 'c.jpg'].map((name) => ({
      name,
      file: new Blob([`\xff\xd8\xff${name}`]),
    }));
    await addFiles(store, files);
    const all = photos(store);
    const [a, b, c] = all as [Photo, Photo, Photo];
    const albums = () => readAlbums(store.getSnapshot().records, photos(store));
    const inside = () =>
      albums()[0]
        ?.photos.map(({ id }) => id)
        .sort();
    const sorted = (...some: Photo[]) => some.map(({ id }) => id).sort();
    await createAlbum(store, ' Sea ', [a, b]);
    expect(albums()).toMatchObject([{ title: 'Sea' }]);
    expect(inside()).toEqual(sorted(a, b));
    // One that is there already is not in it twice.
    const undo = await addToAlbum(store, albums()[0]!, [b, c]);
    expect(inside()).toEqual(sorted(a, b, c));
    await undo();
    expect(inside()).toEqual(sorted(a, b));
    const back = await takeFromAlbum(store, albums()[0]!, [a]);
    expect(inside()).toEqual([b.id]);
    await back();
    await renameAlbum(store, albums()[0]!, 'Lake');
    await settled(store);
    expect(albums()[0]!.title).toBe('Lake');
    // A deleted photo comes back to its album as well.
    const bring = await removePhotos(store, [a, b]);
    expect(albums()).toEqual([]);
    await bring();
    expect(inside()).toEqual(sorted(a, b));
    const restore = await removeAlbum(store, albums()[0]!);
    expect(albums()).toEqual([]);
    expect(photos(store)).toHaveLength(3);
    await restore();
    await settled(store);
    expect(albums()).toHaveLength(1);
    await store.close();
  });
  it('says of many photos at once where they were, and takes it back', async () => {
    const store = await open();
    await settled(store);
    await addSamples(store, 'en');
    // Undated photos sort by creation minute. Compare against the server's
    // confirmed time even if the first upload crossed a minute boundary.
    await settled(store);
    const before = photos(store);
    const kyoto = { latitude: 35, longitude: 135.8, timeZone: 'Asia/Tokyo' };
    const undo = await placePhotos(store, before, kyoto, zone);
    expect(new Set(photos(store).map(({ place }) => place!.latitude))).toEqual(new Set([35]));
    await undo();
    await settled(store);
    expect(photos(store)).toEqual(before);
    await store.close();
  });
  it('takes out only the samples', async () => {
    const store = await open();
    await addFiles(store, [{ name: 'mine.png', file: new Blob(['\x89PNG']) }]);
    await addSamples(store, 'zh-Hans');
    expect(hasSamples(store)).toBe(true);
    expect(photos(store).some(({ caption }) => caption === '刚好赶上')).toBe(true);
    await removeSamples(store);
    await settled(store);
    expect(photos(store)).toHaveLength(1);
    // The albums of the examples went with them.
    expect(store.getSnapshot().records).toHaveLength(1);
    await store.close();
  });
});

const photo = (day: string, more: Partial<Photo> = {}): Photo => ({
  ...{ id: `${day}${more.caption ?? ''}`, zoneId: 'z', assetId: 'a', isFilm: false, caption: '' },
  ...{ day, time: '12:00', takenAt: `${day}T12:00:00Z`, order: day, favorite: false },
  ...{ sample: false, ...more },
});
const trip = (id: string, from: string, to: string, latitude?: number, longitude?: number) => ({
  ...{ id, title: id, from, to, places: [{ name: id, latitude, longitude }] },
});

describe('chapters', () => {
  const trips = [trip('Kyoto', '2026-03-02', '2026-03-08', 35, 135.8)];
  it('puts photos under the trip they were taken on, and the others under their month', () => {
    const all = [
      photo('2026-03-20'),
      photo('2026-03-03'),
      photo('2026-03-02'),
      photo('2026-03-01'),
    ];
    expect(chaptersOf(all, trips).map(({ key, photos }) => [key, photos.length])).toEqual([
      ['2026-03', 2],
      ['trip:Kyoto', 2],
    ]);
  });
  it('leaves out who stayed at home, and what nobody knows the day of', () => {
    const home = photo('2026-03-03', { place: { latitude: 52, longitude: 13 } });
    const unknown = photo('2026-03-04', { takenAt: undefined });
    expect(chaptersOf([unknown, home], trips).map(({ key }) => key)).toEqual(['2026-03']);
  });
  it('shows what was just added first, once', () => {
    const [now, old] = [photo('2026-03-20'), photo('2019-05-01')];
    const chapters = chaptersOf([now, old], [], new Set([old.id]));
    expect(chapters.map(({ key }) => key)).toEqual(['new', '2026-03']);
  });
});

describe('the first words', () => {
  const trips = [
    trip('Kyoto', '2026-03-02', '2026-03-08'),
    trip('Rome', '2025-10-01', '2025-10-04'),
  ];
  it('knows the trip and what was years ago on this day', () => {
    const all = [photo('2026-03-02'), photo('2024-03-03'), photo('2023-03-03')];
    const { now, memory } = greet(all, trips, '2026-03-03')!;
    expect(now).toMatchObject({ trip: { id: 'Kyoto' }, count: 1 });
    expect(memory).toMatchObject({ kind: 'day', years: 2, count: 1 });
    // Nobody took one on this very day, but two days later.
    const near = greet([photo('2026-03-02'), photo('2025-03-05')], trips, '2026-03-03')!;
    expect(near.memory).toMatchObject({ kind: 'week', years: 1, count: 1 });
    // Over the turn of a year.
    expect(greet([photo('2023-12-31')], [], '2026-01-01')!.memory).toMatchObject({
      kind: 'week',
      years: 2,
    });
  });
  it('goes back to the last trip on other days, and says less without one', () => {
    const all = [photo('2026-02-01'), photo('2025-10-02'), photo('2019-10-02')];
    expect(greet(all, trips, '2026-02-02')).toMatchObject({
      now: { count: 3, since: '2019' },
      memory: { kind: 'trip', trip: { id: 'Rome' }, count: 1 },
    });
    expect(greet(all, [], '2026-02-02')).toEqual({ now: { count: 3, films: 0, since: '2019' } });
    // A video is none of the photos.
    const mixed = [...all, photo('2019-10-02', { isFilm: true })];
    expect(greet(mixed, [], '2026-02-02')).toMatchObject({ now: { count: 4, films: 1 } });
    expect(greet([], trips, '2026-02-02')).toBeUndefined();
  });
});

describe('the wall', () => {
  const spec = { width: 1000, row: 200, gap: 4, stretch: 1.35, headHeight: () => 50 };
  const ratioOf = ({ ratio }: Photo) => ratio ?? 1;
  const many = Array.from({ length: 23 }, (_, i) =>
    photo('2026-03-03', { id: `${i}`, ratio: [0.66, 1.5, 1, 1.78, 9][i % 5]! }),
  );
  it('ends full rows on both edges and covers nothing', () => {
    const wall = layOut(chaptersOf([...many, photo('2026-01-01')], []), { ...spec, ratioOf });
    const rows = [...Map.groupBy(wall.tiles, ({ y }) => y).values()];
    for (const row of rows.slice(0, -2)) {
      const last = row.at(-1)!;
      expect(last.x + last.width).toBeCloseTo(1000);
    }
    for (const [i, a] of wall.tiles.entries())
      for (const b of wall.tiles.slice(i + 1))
        expect(
          a.x + a.width <= b.x + 0.01 ||
            b.x + b.width <= a.x + 0.01 ||
            a.y + a.height <= b.y + 0.01 ||
            b.y + b.height <= a.y + 0.01,
        ).toBe(true);
    expect(wall.height).toBeCloseTo(Math.max(...wall.tiles.map(({ y, height }) => y + height)));
  });
  it('puts small chapters beside each other where they fit', () => {
    const chapters = chaptersOf(
      [photo('2026-03-03'), photo('2026-02-03'), photo('2026-01-03')],
      [],
    );
    const wide = layOut(chapters, { ...spec, ratioOf });
    expect(new Set(wide.heads.map(({ y }) => y)).size).toBe(1);
    const phone = layOut(chapters, { ...spec, ratioOf, width: 390 });
    expect(new Set(phone.heads.map(({ y }) => y)).size).toBe(3);
  });
  it('leaves no hole beside a month with a single photo', () => {
    const days = ['2026-11-02', '2026-10-05', '2026-10-04', '2026-10-03'];
    const chapters = chaptersOf(
      days.map((day) => photo(day, { ratio: 1.5 })),
      [],
    );
    const wall = layOut(chapters, { ...spec, ratioOf });
    expect(new Set(wall.tiles.map(({ y }) => y)).size).toBe(1);
    const last = wall.tiles.at(-1)!;
    expect(last.x + last.width).toBeCloseTo(1000, 0);
  });
  it('is quick with the photos of twenty years', () => {
    const lots = Array.from({ length: 30_000 }, (_, i) =>
      photo(new Date(1.8e12 - i * 2e7).toISOString().slice(0, 10), { id: `${i}` }),
    );
    const start = performance.now();
    layOut(chaptersOf(lots, []), { ...spec, ratioOf });
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

it('finds photos by every word that is known about them', () => {
  const all = [photo('2026-03-03', { caption: 'Café' }), photo('2026-02-03')];
  const about = known(({ caption, day }: Photo) => [
    caption,
    day.startsWith('2026-03') ? 'March' : 'May',
  ]);
  expect(find(all, 'cafe march', about)).toHaveLength(1);
  expect(find(all, 'cafe may', about)).toHaveLength(0);
  expect(find(all, ' ', about)).toHaveLength(2);
});

it('names the trips in the samples of someone without an account', async () => {
  const store = memoryStore();
  await addSampleTrips(store, 'en');
  await addSamples(store, 'en');
  const { records } = store.getSnapshot();
  const chapters = chaptersOf(readPhotos(records), readTrips(records as CloudRecord[]));
  expect(chapters.filter((one) => one.trip).map((one) => one.trip!.title)).toEqual([
    'Seven days in Kyoto',
    'Around Iceland by van',
  ]);
});
