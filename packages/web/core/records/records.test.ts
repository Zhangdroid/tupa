import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { CloudError, TupaClient } from '@tupa/sdk';
import { assetHash } from '@tupa/sdk/assets';
import { sqliteDriver } from '@tupa/sdk/offline';
import { fixture } from '../../../../server/runtime/test-installation';
import { syncDisplay } from './display';
import { homeZone } from './home-zone';
import { memoryStore } from './memory';
import { replicaStore } from './replica';
import type { PersonalRecords, RecordStore } from './types';

const header = { type: 'tupa.trip', payload: { title: 'Kyoto' } };
const titles = (store: RecordStore) =>
  store
    .getSnapshot()
    .records.map((r) => (typeof r.payload.title === 'string' ? r.payload.title : ''))
    .sort((a, b) => a.localeCompare(b));

async function replica(types?: AppDeclarationInput['types']) {
  const { platform, client, transport } = await fixture();
  let online = true;
  let damaged = false;
  const asked: string[] = [];
  const flaky: typeof fetch = (url, init) => {
    if (!online) return Promise.reject(new TypeError('Failed to fetch'));
    asked.push(new URL(url instanceof Request ? url.url : url).pathname);
    if (damaged && asked.at(-1)?.startsWith('/v1/assets/'))
      return Promise.resolve(new Response('wrong!'));
    return transport(url, init);
  };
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
  return {
    device,
    asked,
    platform,
    damage: (value: boolean) => (damaged = value),
    connect: (value: boolean) => (online = value),
  };
}

it('aborts a backward directory scan before publishing a partial role or opening zones', async () => {
  const { platform, client } = await fixture();
  const account = { origin: platform.origin, accountId: (await client.account()).id };
  const db = sqliteDriver(new DatabaseSync(':memory:'));
  const store = replicaStore({ db, client, account, directory: 'tupa.trip', interval: 0 });
  const options = { type: 'tupa.trip', payload: { title: 'Trip' } };
  const first = await client.create(options.type, options.payload);
  const second = await client.create(options.type, options.payload);
  const page = client.ownedRecords.bind(client);
  const listing = vi.spyOn(client, 'ownedRecords');
  for (const item of [first, second, first]) {
    listing.mockResolvedValueOnce({
      items: [item],
      zones: { [item.zoneId]: { role: 'edit', owner: { name: 'Zoe' } } },
      next: item.zoneId + '.' + item.id,
    });
  }
  await store.sync();
  expect(listing).toHaveBeenCalledTimes(3);
  expect(store.getSnapshot()).toMatchObject({ sync: 'blocked', records: [], zones: {} });
  // A real directory can split two records in the same zone across pages.
  listing.mockClear().mockImplementation((type, options) => page(type, { ...options, limit: 1 }));
  await store.sync();
  expect(listing).toHaveBeenCalledTimes(2);
  expect(store.getSnapshot()).toMatchObject({ sync: 'synced', zones: {} });
  expect(store.getSnapshot().records).toHaveLength(2);
  listing.mockRestore();
  await store.close();
});

it('blocks a reused history position even when the directory would otherwise be idle', async () => {
  const { device, platform, asked } = await replica();
  const db = sqliteDriver(new DatabaseSync(':memory:'));
  const phone = device(db);
  const { zoneId, id } = await phone.createZone('Trip', header);
  await phone.sync();
  await phone.close();
  const [{ mark }] = (await platform.db.all<{ mark: string }>(
    'SELECT mark FROM change_marks JOIN changes USING(seq) WHERE zone=? ORDER BY seq DESC LIMIT 1',
    zoneId,
  )) as [{ mark: string }];
  const replace = (value: string) =>
    platform.db.run(
      'UPDATE change_marks SET mark=? WHERE seq=(SELECT max(seq) FROM changes WHERE zone=?)',
      value,
      zoneId,
    );
  await replace('0'.repeat(32));
  const copy = device(db);
  asked.length = 0;
  await copy.sync();
  expect(copy.getSnapshot()).toMatchObject({ sync: 'blocked', blockedBy: 'behind' });
  await copy.write(zoneId, [{ kind: 'update', id, patch: { title: 'Waiting' } }]);
  await copy.sync();
  expect(copy.getSnapshot().pending).toBe(1);
  expect(asked).not.toContain('/v1/sync');
  await replace(mark);
  await copy.sync();
  expect(copy.getSnapshot().pending).toBe(0);
});

it('keeps one reviewed edit private and paused across restart while the rest of a trip syncs', async () => {
  const { device } = await replica();
  const db = sqliteDriver(new DatabaseSync(':memory:'));
  const store = device(db);
  const { zoneId, id } = await store.createZone('Trip', header);
  await store.sync();
  await store.write(zoneId, [{ kind: 'update', id, patch: { title: 'Local' } }]);
  const first = (await store.pendingRecords!(zoneId)).items[0]!;
  await store.write(zoneId, [{ kind: 'update', id, patch: { title: 'Newer' } }]);
  await expect(store.recover!(zoneId, { ...first, action: 'export' })).rejects.toThrow(
    'review_changed',
  );
  const review = (await store.pendingRecords!(zoneId)).items[0]!;
  await store.recover!(zoneId, { ...review, action: 'pause' });
  await store.close();
  await expect(store.recover!(zoneId, { ...review, action: 'export' })).rejects.toThrow(
    'zone_not_found',
  );
  const copy = device(db);
  await copy.write(zoneId, [{ kind: 'create', type: 'tupa.task', payload: { title: 'Other' } }]);
  await copy.sync();
  expect(copy.getSnapshot()).toMatchObject({ pending: 2, sync: 'blocked' });
  expect((await copy.pendingRecords!(zoneId)).items).toEqual([{ ...review, paused: true }]);
  const data = (await copy.recover!(zoneId, { ...review, action: 'export' }))!;
  expect(data).not.toContain('Kyoto');
  expect(data).not.toContain('Other');
  expect(JSON.parse(data)).toMatchObject({
    version: 1,
    operations: [
      { op: review.operations[0], patch: { title: 'Local' } },
      { op: review.operations[1], patch: { title: 'Newer' } },
    ],
  });
  await copy.recover!(zoneId, { ...review, action: 'retry' });
  expect(copy.getSnapshot()).toMatchObject({ pending: 0, sync: 'synced' });
  expect(titles(copy)).toEqual(['Newer', 'Other']);
});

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
  it('retains unsent work after timeouts, throttling and refusals until recovery', async () => {
    const { platform, client } = await fixture();
    const account = { origin: platform.origin, accountId: (await client.account()).id };
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    const phone = replicaStore({ db, client, account, directory: 'tupa.trip', interval: 0 });
    expect(syncDisplay(phone.getSnapshot())).toMatchObject({ waiting: true, allowsEmpty: false });
    await phone.createZone('Trip', header);
    const listing = vi.spyOn(client, 'ownedRecords');
    for (const status of [408, 429, 503, 403, 409]) {
      listing.mockRejectedValueOnce(new CloudError(status, 'failed'));
      await phone.sync();
      const sync = [403, 409].includes(status) ? 'blocked' : 'offline';
      expect(phone.getSnapshot()).toMatchObject({ sync });
      expect(syncDisplay(phone.getSnapshot())).toMatchObject({
        showsNotice: true,
        offersRetry: sync === 'offline',
        allowsEmpty: false,
      });
      expect(phone.getSnapshot().pending).toBeGreaterThan(0);
    }
    await phone.sync();
    expect(phone.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
    expect(syncDisplay(phone.getSnapshot())).toMatchObject({
      allowsEmpty: true,
      showsNotice: false,
    });
    await phone.close();
  });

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

  it('asks once when nothing is new, and then only for the zone with news', async () => {
    const { device, asked } = await replica();
    const [phone, laptop] = [device(), device()];
    const { zoneId } = await phone.createZone('Trip', header);
    const gone = await phone.createZone('Trip', header);
    await phone.createZone('Trip', header);
    await phone.write(gone.zoneId, [{ kind: 'remove', id: gone.id }]);
    await phone.sync();
    await laptop.sync();
    await phone.sync();

    asked.length = 0;
    await phone.sync();
    expect(asked).toEqual(['/v1/me/records']);
    expect(phone.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });

    await laptop.write(zoneId, [{ kind: 'create', type: 'tupa.task', payload: { title: 'Pack' } }]);
    await laptop.sync();
    asked.length = 0;
    await phone.sync();
    expect(asked).toEqual(['/v1/me/records', '/v1/sync']);
    expect(titles(phone)).toContain('Pack');
    await Promise.all([phone.close(), laptop.close()]);
  });

  it('asks once whose account it is, however many zones a new device opens', async () => {
    const { device, asked } = await replica();
    const phone = device();
    for (let n = 0; n < 6; n++) await phone.createZone('Trip', header);
    await phone.sync();
    await phone.close();
    asked.length = 0;
    const laptop = device();
    await laptop.sync();
    expect(titles(laptop)).toHaveLength(6);
    expect(asked.toSorted()).toEqual([
      '/v1/me',
      '/v1/me/records',
      ...Array.from({ length: 6 }, () => '/v1/sync'),
    ]);
    await laptop.close();
  });

  it('restores the last complete sync only for this origin, account and app', async () => {
    const { client, platform } = await fixture();
    const accountId = (await client.account()).id;
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    const device = (id = accountId, origin = platform.origin, directory = 'tupa.trip') =>
      replicaStore({ db, client, account: { origin, accountId: id }, directory, interval: 0 });
    const first = device();
    expect(first.getSnapshot().lastSync).toBeUndefined();
    await first.sync();
    const saved = first.getSnapshot().lastSync;
    expect(saved).toBeGreaterThan(0);
    await first.close();
    expect(device('another').getSnapshot().lastSync).toBeUndefined();
    expect(device(accountId, 'https://elsewhere.example').getSnapshot().lastSync).toBeUndefined();
    expect(device(accountId, platform.origin, 'tupa.note').getSnapshot().lastSync).toBeUndefined();
    const reopened = device();
    expect(reopened.getSnapshot().lastSync).toBe(saved);
    db.exec(
      "CREATE TRIGGER no_room BEFORE INSERT ON tupa_sync_success_v1 BEGIN SELECT RAISE(ABORT,'full'); END;",
    );
    await reopened.createZone('Trip', header);
    await reopened.sync();
    expect(reopened.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
    await reopened.close();
    const again = device();
    expect(again.getSnapshot().lastSync).toBe(saved);
    expect(titles(again)).toEqual(['Kyoto']);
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

/** An owner and a companion on one server, each with a device that can be started again. */
async function companions() {
  const { platform, client: owner, transport } = await fixture();
  const lin = new TupaClient(platform.origin, undefined, transport);
  await lin.register('lin@example.test', 'only a disposable fixture');
  let online = true;
  const sent: string[] = [];
  let omitRoles = false;
  let rejectPost = false;
  const device = async (client: TupaClient, db = sqliteDriver(new DatabaseSync(':memory:'))) =>
    replicaStore({
      db,
      client: new TupaClient(platform.origin, client.credentials, (url, init) => {
        const method = init?.method ?? (url instanceof Request ? url.method : 'GET');
        if (method !== 'GET') sent.push(method);
        if (rejectPost && method === 'POST') {
          rejectPost = false;
          return Promise.reject(new TypeError('Interrupted after upload'));
        }
        if (!online) return Promise.reject(new TypeError('Failed to fetch'));
        const result = transport(url, init);
        if (
          !omitRoles ||
          new URL(url instanceof Request ? url.url : url).pathname !== '/v1/me/records'
        )
          return result;
        return result.then(async (response) => {
          const { zones: _, ...page } = (await response.json()) as Record<string, unknown>;
          return Response.json(page);
        });
      }),
      account: { origin: platform.origin, accountId: (await client.account()).id },
      directory: 'tupa.trip',
      interval: 0,
    });
  const mine = await device(owner);
  const { zoneId, id } = await mine.createZone('Trip', header);
  await mine.sync();
  const join = async (role: 'edit' | 'view' = 'edit') => {
    const { link } = await owner.invite(zoneId, {
      label: 'Kyoto',
      app: 'trip',
      recordId: id,
      role,
    });
    await lin.join(link.split('#')[1]!);
  };
  const userId = (await lin.account()).id;
  return {
    owner,
    lin,
    device,
    mine,
    zoneId,
    join,
    userId,
    sent,
    interruptAfterUpload: () => (rejectPost = true),
    omitRoles: (omit: boolean) => (omitRoles = omit),
    connect: (on: boolean) => (online = on),
  };
}
const task = (title: string) =>
  [{ kind: 'create', type: 'tupa.task', payload: { title, done: false } }] as const;

describe('a zone of someone else', () => {
  it('appears after joining, takes edits both ways and is known without a connection', async () => {
    const { lin, device, mine, zoneId, join, connect } = await companions();
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    const theirs = await device(lin, db);
    await theirs.sync();
    expect(titles(theirs)).toEqual([]);
    await join();
    await theirs.sync();
    expect(titles(theirs)).toEqual(['Kyoto']);
    expect(theirs.getSnapshot().zones[zoneId]?.role).toBe('edit');
    expect(mine.getSnapshot().zones).toEqual({});

    connect(false);
    const restarted = await device(lin, db);
    expect(Object.keys(restarted.getSnapshot().zones)).toEqual([zoneId]);
    await restarted.write(zoneId, task('Pack'));
    connect(true);
    await restarted.sync();
    await mine.sync();
    expect(titles(mine)).toEqual(['Kyoto', 'Pack']);
  });

  it('goes away with its records after a removal and comes back after a new invitation', async () => {
    const { owner, lin, device, mine, zoneId, join, userId, connect } = await companions();
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    const theirs = await device(lin, db);
    await theirs.createZone('Mine', { type: 'tupa.trip', payload: { title: 'Porto' } });
    await join();
    await theirs.sync();
    connect(false);
    await theirs.write(zoneId, task('Not sent'));
    await theirs.sync();
    // No connection is no reason to take anything away.
    expect(titles(theirs)).toEqual(['Kyoto', 'Not sent', 'Porto']);
    connect(true);

    const file = new Blob(['a photo']);
    await mine.write(zoneId, [
      { kind: 'create', type: 'tupa.photo', payload: { title: 'Gate' }, file },
    ]);
    await mine.sync();
    const photo = mine.getSnapshot().records.find(({ type }) => type === 'tupa.photo')!;
    const assetId = photo.payload.assetId as string;
    expect(await (await theirs.file(zoneId, assetId))?.text()).toBe('a photo');

    await owner.removeMember(zoneId, userId);
    await theirs.sync();
    expect(await theirs.file(zoneId, assetId)).toBeUndefined();
    expect(theirs.getSnapshot()).toMatchObject({ sync: 'synced', zones: {}, pending: 0 });
    expect(titles(theirs)).toEqual(['Porto']);
    await expect(theirs.write(zoneId, task('Late'))).rejects.toThrow('zone_not_found');
    expect(titles(await device(lin, db))).toEqual(['Porto']);
    await mine.sync();
    expect(titles(mine)).toEqual(['Gate', 'Kyoto']);

    await join();
    const again = await device(lin, db);
    await again.sync();
    expect(titles(again)).toEqual(['Gate', 'Kyoto', 'Not sent', 'Porto']);
    await mine.sync();
    expect(titles(mine)).toEqual(['Gate', 'Kyoto', 'Not sent']);
  });

  it('recovers after access loss without sending a viewer’s queued file', async () => {
    const {
      owner,
      lin,
      device,
      mine,
      zoneId,
      join,
      userId,
      sent,
      omitRoles,
      interruptAfterUpload,
    } = await companions();
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    await join();
    const guest = await device(lin, db);
    await guest.sync();
    await guest.write(zoneId, [
      {
        kind: 'create',
        type: 'tupa.file',
        payload: { title: 'Ticket' },
        file: new Blob(['ticket']),
      },
    ]);
    const hash = guest.getSnapshot().records.find((r) => r.type === 'tupa.file')!.payload
      .assetId as string;
    sent.length = 0;
    interruptAfterUpload();
    await guest.sync();
    expect(sent).toEqual(['PUT', 'POST']);
    expect(guest.getSnapshot().pending).toBe(1);
    const ops = () => db.all('SELECT op FROM tupa_pending_files_v1');
    const before = ops();
    expect(before).toHaveLength(1);
    const review = (await guest.pendingRecords!(zoneId)).items[0]!;
    await owner.removeMember(zoneId, userId);
    await guest.sync();
    const again = await device(lin, db);
    expect(titles(again)).toEqual([]);
    expect(await again.file(zoneId, hash)).toBeUndefined();
    await expect(again.recover!(zoneId, { ...review, action: 'export' })).rejects.toThrow(
      'zone_not_found',
    );
    await join('view');
    omitRoles(true);
    sent.length = 0;
    await again.sync();
    expect(titles(again)).toEqual([]);
    expect(sent).toEqual([]);
    omitRoles(false);
    await again.sync();
    expect(again.getSnapshot()).toMatchObject({ pending: 1, sync: 'blocked' });
    expect(sent).toEqual([]);
    expect(ops()).toEqual(before);
    await expect(again.recover!(zoneId, { ...review, action: 'export' })).rejects.toThrow(
      'zone_not_found',
    );
    await owner.setRole(zoneId, userId, 'edit');
    await again.sync();
    expect(ops()).toEqual([]);
    expect(again.getSnapshot().pending).toBe(0);
    await mine.sync();
    expect(titles(mine)).toEqual(['Kyoto', 'Ticket']);
    expect(await (await mine.file(zoneId, hash))?.text()).toBe('ticket');
  });

  it('does not use cached edit access when the directory omits roles', async () => {
    const { lin, device, zoneId, join, sent, omitRoles, mine } = await companions();
    await join();
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    const guest = await device(lin, db);
    await guest.sync();
    await guest.write(zoneId, [
      {
        kind: 'create',
        type: 'tupa.file',
        payload: { title: 'Ticket' },
        file: new Blob(['ticket']),
      },
    ]);
    await guest.close();
    const again = await device(lin, db);
    omitRoles(true);
    sent.length = 0;
    await again.sync();
    expect(sent).toEqual([]);
    expect(again.getSnapshot()).toMatchObject({ sync: 'blocked', pending: 1 });
    expect(titles(again)).toEqual(['Kyoto', 'Ticket']);
    omitRoles(false);
    await again.sync();
    expect(again.getSnapshot().pending).toBe(0);
    await mine.sync();
    expect(titles(mine)).toEqual(['Kyoto', 'Ticket']);
  });

  it('refuses edits of a viewer at once and follows a change of role', async () => {
    const { owner, lin, device, mine, zoneId, join, userId } = await companions();
    await join('view');
    const theirs = await device(lin);
    await theirs.sync();
    await expect(theirs.write(zoneId, task('No'))).rejects.toThrow('view_only');
    await owner.setRole(zoneId, userId, 'edit');
    await theirs.sync();
    await theirs.write(zoneId, task('Yes'));
    // Turned down after the edit was made: it waits, and news still arrive.
    await owner.setRole(zoneId, userId, 'view');
    await mine.write(zoneId, task('News'));
    await mine.sync();
    await theirs.sync();
    expect(theirs.getSnapshot()).toMatchObject({ sync: 'blocked', pending: 1 });
    expect(titles(theirs)).toEqual(['Kyoto', 'News', 'Yes']);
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

  // Never one of someone else, even when it is older.
  const zones = { [first]: { role: 'edit' as const, owner: { name: 'Lin' } } };
  const joined = { ...store, getSnapshot: () => ({ ...store.getSnapshot(), zones }) };
  expect(await homeZone(joined, 'app.books.list')).not.toBe(first);
});

it('uses the verified pending source offline and repairs only the damaged cache', async () => {
  const { device, connect, damage } = await replica();
  const db = sqliteDriver(new DatabaseSync(':memory:'));
  connect(false);
  const phone = device(db);
  const { zoneId } = await phone.createZone('Trip', { ...header, file: new Blob(['ticket']) });
  const hash = await assetHash(await new Blob(['ticket']).arrayBuffer());
  const corrupt = () =>
    db.run(
      'UPDATE tupa_app_files_v1 SET body=? WHERE zone=? AND hash=?',
      new Uint8Array([0]),
      zoneId,
      hash,
    );
  corrupt();
  expect(await (await phone.file(zoneId, hash))?.text()).toBe('ticket');
  expect(phone.getSnapshot().pending).toBeGreaterThan(0);
  connect(true);
  await phone.sync();
  expect(phone.getSnapshot().pending).toBe(0);
  corrupt();
  connect(false);
  expect(await phone.file(zoneId, hash)).toBeUndefined();
  connect(true);
  damage(true);
  expect(await phone.file(zoneId, hash)).toBeUndefined();
  damage(false);
  expect(await (await phone.file(zoneId, hash))?.text()).toBe('ticket');
  connect(false);
  expect(await (await phone.file(zoneId, hash))?.text()).toBe('ticket');
  await phone.close();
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

describe('things that lie among everything else of the person', () => {
  const photos: PersonalRecords = { types: ['tupa.photo'], beside: 'tupa.trip' };
  const setUp = async (personal = photos) => {
    const { platform, client, transport } = await fixture();
    let online = true;
    const flaky: typeof fetch = (url, init) =>
      online ? transport(url, init) : Promise.reject(new TypeError('Failed to fetch'));
    const home = client.credentials.zoneId!;
    const db = sqliteDriver(new DatabaseSync(':memory:'));
    const accountId = (await client.account()).id;
    const open = () =>
      replicaStore({
        ...{ db, directory: 'tupa.photo', personal: { ...personal, home }, interval: 0 },
        client: new TupaClient(platform.origin, client.credentials, flaky),
        account: { origin: platform.origin, accountId },
      });
    return { client, home, open, db, connect: (value: boolean) => (online = value) };
  };

  it.each([false, true])(
    'rejects a borrowed trip’s stale thumbnail after rejoining (full disk %s)',
    async (full) => {
      const { lin, owner, userId, join, zoneId } = await companions();
      await join();
      const db = sqliteDriver(new DatabaseSync(':memory:'));
      const store = replicaStore({
        db,
        client: lin,
        directory: 'tupa.photo',
        personal: { ...photos, home: lin.credentials.zoneId! },
        account: { origin: lin.homeOrigin, accountId: userId },
        interval: 0,
      });
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      try {
        await store.sync();
        expect(titles(store)).toContain('Kyoto');
        const hash = await assetHash(new TextEncoder().encode('ticket').buffer);
        await store.keepThumbnail(zoneId, hash, new Blob(['original']));
        expect(await (await store.thumbnail(zoneId, hash))?.text()).toBe('original');
        const delayed = new Blob(['late']);
        const bytes = await delayed.arrayBuffer();
        const pending = Promise.withResolvers<ArrayBuffer>();
        vi.spyOn(delayed, 'arrayBuffer').mockReturnValue(pending.promise);
        const saving = store.keepThumbnail(zoneId, hash, delayed);
        await owner.removeMember(zoneId, userId);
        if (full) {
          const run = db.run.bind(db);
          const write = vi.spyOn(db, 'run').mockImplementation((sql, ...args) => {
            if (sql.startsWith('DELETE FROM tupa_app_thumbnails_v1')) {
              write.mockRestore();
              throw Error('SQLITE_FULL');
            }
            run(sql, ...args);
          });
        }
        clock.mockReturnValue(now + 301_000);
        await store.sync();
        expect(titles(store)).not.toContain('Kyoto');
        expect(await store.thumbnail(zoneId, hash)).toBeUndefined();
        await join();
        clock.mockReturnValue(now + 602_000);
        await store.sync();
        expect(titles(store)).toContain('Kyoto');
        pending.resolve(bytes);
        await saving;
        expect(db.all('SELECT hash FROM tupa_app_thumbnails_v1 WHERE zone=?', zoneId)).toEqual([]);
        await store.keepThumbnail(zoneId, hash, new Blob(['new']));
        expect(await (await store.thumbnail(zoneId, hash))?.text()).toBe('new');
      } finally {
        clock.mockRestore();
        await store.close();
      }
    },
  );

  it('shows only its own types and the headers of the other app, also offline', async () => {
    const { client, home, open, db, connect } = await setUp();
    const sea = new TextEncoder().encode('sea').buffer;
    const assetId = await assetHash(sea);
    await client.upload(assetId, sea);
    await client.create('tupa.photo', { title: 'Sea', assetId });
    await client.create('tupa.note', { title: 'Milk', content: 'Two' });
    const trips = replicaStore({
      ...{ db: sqliteDriver(new DatabaseSync(':memory:')), directory: 'tupa.trip', interval: 0 },
      client,
      account: { origin: client.homeOrigin, accountId: (await client.account()).id },
    });
    await trips.createZone('Trip', header, [{ type: 'tupa.task', payload: { title: 'Pack' } }]);
    await trips.sync();
    const store = open();
    await store.sync();
    expect(titles(store)).toEqual(['Kyoto', 'Sea']);
    await expect(store.createZone('Trip', header)).rejects.toThrow('not_writable');
    expect(db.all('SELECT type FROM tupa_docs_v1')).toEqual([{ type: 'tupa.photo' }]);
    await expect(
      store.write(home, [
        { kind: 'create', type: 'tupa.photo', payload: { title: 'First', assetId } },
        { kind: 'create', type: 'tupa.note', payload: { title: 'Milk', content: 'Hidden' } },
      ]),
    ).rejects.toThrow('not_writable');
    expect(store.getSnapshot().pending).toBe(0);
    expect(store.getSnapshot()).toMatchObject({ home, sync: 'synced' });
    await store.write(home, [
      { kind: 'create', type: 'tupa.photo', payload: { title: 'Snow', assetId } },
    ]);
    await store.sync();
    expect((await client.zoneRecords(home, { type: 'tupa.photo' })).items).toHaveLength(2);
    connect(false);
    expect(titles(open())).toEqual(['Kyoto', 'Sea', 'Snow']);
  });
  it('keeps what it needs from inside the other zones, and changes only what it said', async () => {
    const { client, home, open, db, connect } = await setUp({
      types: ['tupa.task'],
      beside: 'tupa.trip',
      inside: { types: ['tupa.task', 'tupa.participant'], write: ['tupa.task'] },
    });
    const trips = replicaStore({
      ...{ db: sqliteDriver(new DatabaseSync(':memory:')), directory: 'tupa.trip', interval: 0 },
      client,
      account: { origin: client.homeOrigin, accountId: (await client.account()).id },
    });
    const { zoneId, id } = await trips.createZone('Trip', header, [
      { type: 'tupa.task', payload: { title: 'Pack' } },
      { type: 'tupa.participant', payload: { name: 'Lin' } },
      { type: 'tupa.place', payload: { name: 'Temple' } },
    ]);
    await trips.sync();
    const store = open();
    await store.sync();
    const seen = () => store.getSnapshot().records.map(({ type }) => type);
    expect(seen().sort()).toEqual(['tupa.participant', 'tupa.task', 'tupa.trip']);
    expect(db.all('SELECT type FROM tupa_docs_v1 ORDER BY type').map((row) => row.type)).toEqual(
      seen().sort(),
    );
    const task = store.getSnapshot().records.find(({ type }) => type === 'tupa.task')!;

    connect(false);
    await store.write(zoneId, [
      { kind: 'update', id: task.id, patch: { done: true } },
      { kind: 'create', type: 'tupa.task', payload: { title: 'Passport' } },
    ]);
    await store.write(home, [{ kind: 'create', type: 'tupa.task', payload: { title: 'Milk' } }]);
    await store.sync();
    expect(titles(open())).toEqual(['', 'Kyoto', 'Milk', 'Pack', 'Passport']);
    for (const write of [
      { kind: 'update', id, patch: { title: 'Nara' } },
      { kind: 'remove', id },
      { kind: 'create', type: 'tupa.participant', payload: { name: 'Mia' } },
    ] as const)
      await expect(store.write(zoneId, [write])).rejects.toThrow('not_writable');

    connect(true);
    await store.sync();
    expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
    await trips.write(zoneId, [
      { kind: 'create', type: 'tupa.task', payload: { title: 'Tickets' } },
    ]);
    await trips.sync();
    expect(titles(trips)).toEqual(['', '', 'Kyoto', 'Pack', 'Passport', 'Tickets']);
    // News from inside the zone come at the next look, not after minutes.
    await store.sync();
    expect(titles(store)).toContain('Tickets');
  });
  it('says how far a long first copy is', async () => {
    const { client, open } = await setUp();
    for (let at = 0; at < 520; at++)
      await client.create('tupa.note', { title: `Note ${at}`, content: 'Milk' });
    const sea = new TextEncoder().encode('sea').buffer;
    const assetId = await assetHash(sea);
    await client.upload(assetId, sea);
    await client.create('tupa.photo', { title: 'Sea', assetId });
    const store = open();
    const seen: (number | undefined)[] = [];
    store.subscribe(() => seen.push(store.getSnapshot().arriving));
    await store.sync();
    expect(seen[0]).toBeGreaterThan(0.5);
    expect(seen.at(-1)).toBeUndefined();
    expect(titles(store)).toEqual(['Sea']);
  });
  it('keeps small copies on the device and on the server', async () => {
    const { client, home, open, connect } = await setUp();
    const store = open();
    const photo = new Blob(['large']);
    const [id] = await store.write(home, [
      { kind: 'create', type: 'tupa.photo', payload: { title: 'Sea' }, file: photo },
    ]);
    await store.sync();
    const hash = store.getSnapshot().records.find((one) => one.id === id)!.payload
      .assetId as string;
    expect(await store.thumbnail(home, hash)).toBeUndefined();
    const small = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])]);
    await store.keepThumbnail(home, hash, small);
    expect((await client.zoneThumbnail(home, hash)).size).toBe(small.size);
    connect(false);
    expect((await store.thumbnail(home, hash))?.size).toBe(small.size);
  });
});

it('retries a damaged attachment after restart without sending bad bytes', async () => {
  const { device } = await replica();
  const db = sqliteDriver(new DatabaseSync(':memory:'));
  const phone = device(db);
  const { zoneId, id } = await phone.createZone('Trip', header);
  await phone.sync();
  await phone.write(zoneId, [{ kind: 'update', id, patch: {}, file: new Blob(['ticket']) }]);
  db.run('UPDATE tupa_pending_files_v1 SET body=?', new TextEncoder().encode('bad'));
  await phone.sync();
  expect(phone.getSnapshot()).toMatchObject({ sync: 'blocked', pending: 1 });
  db.run('UPDATE tupa_pending_files_v1 SET body=?', new TextEncoder().encode('ticket'));
  const again = device(db);
  await again.sync();
  expect(again.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
});

it('pauses writes to an older server without forgetting a newer trip', async () => {
  const { device, platform } = await replica();
  const db = sqliteDriver(new DatabaseSync(':memory:'));
  const phone = device(db);
  const { zoneId } = await phone.createZone('Trip', header);
  await phone.sync();
  await phone.write(zoneId, task('Saved'));
  await phone.sync();
  await phone.write(zoneId, task('Waiting'));
  // Simulate a restore by rolling the disposable server's change feed back one step.
  await platform.db.run(
    'DELETE FROM changes WHERE zone=? AND seq=(SELECT max(seq) FROM changes WHERE zone=?)',
    zoneId,
    zoneId,
  );
  const again = device(db);
  await again.sync();
  expect(again.getSnapshot()).toMatchObject({ sync: 'blocked', pending: 1, blockedBy: 'behind' });
  expect(titles(again)).toEqual(['Kyoto', 'Saved', 'Waiting']);
});
