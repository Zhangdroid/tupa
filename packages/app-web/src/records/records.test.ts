import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vite-plus/test';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { fixture } from '../../../../server/runtime/test-installation';
import { homeZone } from './home-zone';
import { memoryStore } from './memory';
import { replicaStore } from './replica';
import type { RecordStore } from './types';

const header = { type: 'tupa.trip', payload: { title: 'Kyoto' } };
const titles = (store: RecordStore) =>
  store
    .getSnapshot()
    .records.map((r) => (typeof r.payload.title === 'string' ? r.payload.title : ''))
    .sort((a, b) => a.localeCompare(b));

async function replica(types?: AppDeclarationInput['types']) {
  const { platform, client, transport } = await fixture();
  let online = true;
  const flaky: typeof fetch = (url, init) =>
    online ? transport(url, init) : Promise.reject(new TypeError('Failed to fetch'));
  const account = { origin: platform.origin, accountId: (await client.account()).id };
  const device = (db = sqliteDriver(new DatabaseSync(':memory:'))) =>
    replicaStore({
      db,
      client: new TupaClient(platform.origin, client.credentials, flaky),
      account,
      directory: 'tupa.trip',
      types,
      interval: 0,
    });
  return { device, connect: (value: boolean) => (online = value) };
}

describe.each([
  ['memory', async () => memoryStore()],
  ['replica', async () => (await replica()).device()],
])('%s store', (_name, open) => {
  it('keeps the file that a record names', async () => {
    const store = await open();
    const { zoneId, id } = await store.createZone('Trip', { ...header, file: new Blob(['sea']) });
    const nameOf = (one: string) =>
      store.getSnapshot().records.find((r) => r.id === one)?.payload.assetId as string;
    expect(await (await store.file(zoneId, nameOf(id)))?.text()).toBe('sea');
    const [person] = await store.write(zoneId, [
      { kind: 'update', id, patch: {}, file: new Blob(['snow']) },
      {
        kind: 'create',
        type: 'tupa.participant',
        payload: { name: 'Lin' },
        file: new Blob(['me']),
      },
    ]);
    expect(await (await store.file(zoneId, nameOf(id)))?.text()).toBe('snow');
    expect(await (await store.file(zoneId, nameOf(person!)))?.text()).toBe('me');
    expect(await store.file(zoneId, '0'.repeat(64))).toBeUndefined();
    await store.close();
  });

  it('creates, edits, deletes and restores', async () => {
    const store = await open();
    let changes = 0;
    store.subscribe(() => changes++);
    const { zoneId, id } = await store.createZone('Trip', header, [
      { type: 'tupa.participant', payload: { name: 'Lin' } },
    ]);
    const [task] = await store.write(zoneId, [
      { kind: 'create', type: 'tupa.task', payload: { title: 'Pack', done: false } },
      { kind: 'update', id, patch: { title: 'Kyoto in spring' } },
    ]);
    expect(titles(store)).toEqual(['', 'Kyoto in spring', 'Pack']);
    await store.write(zoneId, [{ kind: 'remove', id: task! }]);
    expect(titles(store)).toEqual(['', 'Kyoto in spring']);
    await store.write(zoneId, [{ kind: 'restore', id: task! }]);
    expect(titles(store)).toContain('Pack');
    expect(changes).toBeGreaterThanOrEqual(4);
    await store.close();
  });

  it('rejects an invalid record and keeps the last good state', async () => {
    const store = await open();
    const { zoneId } = await store.createZone('Trip', header);
    await expect(
      store.write(zoneId, [{ kind: 'create', type: 'tupa.task', payload: { title: '' } }]),
    ).rejects.toThrow();
    expect(titles(store)).toEqual(['Kyoto']);
    await store.close();
  });
});

describe('replica store', () => {
  it('keeps edits made offline and delivers them to another device', async () => {
    const { device, connect } = await replica();
    const phone = device();
    const laptop = device();
    connect(false);
    const { zoneId } = await phone.createZone('Trip', header);
    await phone.sync();
    expect(phone.getSnapshot()).toMatchObject({ sync: 'offline' });
    expect(phone.getSnapshot().pending).toBeGreaterThan(0);

    connect(true);
    await phone.sync();
    expect(phone.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
    await laptop.sync();
    expect(titles(laptop)).toEqual(['Kyoto']);

    await laptop.write(zoneId, [{ kind: 'create', type: 'tupa.task', payload: { title: 'Pack' } }]);
    await laptop.sync();
    await phone.sync();
    expect(titles(phone)).toEqual(['Kyoto', 'Pack']);
    await Promise.all([phone.close(), laptop.close()]);
  });

  it('reopens unsent edits after a restart', async () => {
    const { device, connect } = await replica();
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    connect(false);
    const first = device(db);
    await first.createZone('Trip', header);
    await first.close();
    const second = device(db);
    expect(titles(second)).toEqual(['Kyoto']);
    expect(second.getSnapshot().pending).toBeGreaterThan(0);
    await second.close();
  });

  it('refuses an edit that breaks the declared fields before it can hold up the others', async () => {
    const pots = 'app.herbs.item';
    const { device } = await replica({
      'app.herbs.list': {},
      [pots]: {
        title: 'title',
        fields: { title: { type: 'text', required: true }, pots: { type: 'integer' } },
      },
    });
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    const create = (payload: Record<string, string | number>) =>
      [{ kind: 'create', type: pots, payload }] as const;
    const first = device(db);
    const { zoneId } = await first.createZone('Herbs', { type: 'app.herbs.list', payload: {} });
    await expect(first.write(zoneId, create({ title: 'Mint', pots: 1.5 }))).rejects.toThrow(
      'invalid_app_fields',
    );
    await first.write(zoneId, create({ title: 'Mint', pots: 2 }));
    await first.close();
    // Also for a list that was opened again.
    const second = device(db);
    await expect(second.write(zoneId, create({ pots: 3 }))).rejects.toThrow('invalid_app_fields');
    await second.sync();
    expect(second.getSnapshot()).toMatchObject({ pending: 0 });
    expect(titles(second)).toEqual(['', 'Mint']);
    await second.close();
  });

  it('does not notify screens when a poll finds nothing new', async () => {
    const { device } = await replica();
    const store = device();
    await store.createZone('Trip', header);
    await store.sync();
    let changes = 0;
    store.subscribe(() => changes++);
    const before = store.getSnapshot();
    await store.sync();
    expect(changes).toBe(0);
    expect(store.getSnapshot()).toBe(before);
    await store.close();
  });
});

it('keeps one zone for quick edits, and the oldest one of two devices', async () => {
  const store = memoryStore();
  const [first, second] = await Promise.all([
    homeZone(store, 'app.books.list'),
    homeZone(store, 'app.books.list'),
  ]);
  expect(second).toBe(first);
  await store.createZone('Books', { type: 'app.books.list', payload: {} });
  await store.createZone('Films', { type: 'app.films.list', payload: {} });
  expect(await homeZone(store, 'app.books.list')).toBe(first);
});

it('brings a file to another device, also when it was added without a connection', async () => {
  const { device, connect } = await replica();
  connect(false);
  const [first, second] = [device(), device()];
  const { zoneId, id } = await first.createZone('Trip', { ...header, file: new Blob(['sea']) });
  await first.sync();
  expect(first.getSnapshot().pending).toBeGreaterThan(0);
  connect(true);
  await first.sync();
  expect(first.getSnapshot()).toMatchObject({ pending: 0, sync: 'synced' });
  await second.sync();
  const { assetId } = second.getSnapshot().records.find((r) => r.id === id)!.payload;
  expect(await (await second.file(zoneId, assetId as string))?.text()).toBe('sea');
  // Seen once, it stays.
  connect(false);
  expect(await (await second.file(zoneId, assetId as string))?.text()).toBe('sea');
});
