/// <reference types="node" />
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import { serverDevices, serverStore } from '@tupa/app-web/records/testing';
import { describe, expect, it } from 'vite-plus/test';
import { addEntries, type EntryInput, removeEntry, saveEntry, saveLimit } from './actions';
import { app } from './app';
import { briefOf, briefOfKind, lastMonths, monthIn, roomOf, roundUp } from './brief';
import { addSamples, addSampleTrips, hasSamples, removeSamples } from './samples';
import { tableOf } from './table';
import {
  byKind,
  daysOf,
  type Entry,
  type Line,
  linesOf,
  mainCurrency,
  readEntries,
  readLimit,
  readTripLines,
  search,
  sumOf,
  tripNow,
  usualOf,
} from './model';

const input = (more: Partial<EntryInput> = {}): EntryInput => ({
  ...{ title: 'Coffee', minor: 450, back: 0, currency: 'USD', day: '2026-12-10', kind: 'food' },
  ...more,
});
const entries = (store: RecordStore) => readEntries(store.getSnapshot().records);
const lines = (store: RecordStore, to = '2026-12-31') => linesOf(entries(store), [], to);
const days = (store: RecordStore, to?: string) =>
  lines(store, to).map(({ day, minor }) => `${day} ${minor}`);
const noRates = () => undefined;

const entry = (more: Partial<Entry> = {}): Entry => ({
  ...{ id: '1', zoneId: 'z', title: 'Rent', minor: 100_00, back: 0, currency: 'USD' },
  ...{ day: '2026-01-31', kind: 'home', except: [], sample: false },
  ...more,
});

// The server is stricter than memory. An edit it refuses would keep everything from syncing.
describe.each([
  ['memory', async () => memoryStore([], undefined, app.personal)],
  [
    'server',
    () =>
      serverStore({
        ...{ directory: app.directory, app: 'money', types: app.types! },
        personal: app.personal!,
      }),
  ],
])('%s', (name, open) => {
  const settled = async (store: RecordStore) => {
    await store.sync();
    if (name === 'server')
      expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  };

  it('keeps a receipt with an expense, and takes it off again', async () => {
    const store = await open();
    const receipt = { file: new Blob(['a photo']), mime: 'image/jpeg' };
    await addEntries(store, [input({ receipt })]);
    const [before] = lines(store);
    expect(before!.entry!.receipt).toMatchObject({ mime: 'image/jpeg' });
    const { zoneId, receipt: kept } = before!.entry!;
    expect(await (await store.file(zoneId, kept!.assetId))!.text()).toBe('a photo');
    await saveEntry(store, input({ title: 'Tea' }), before!);
    expect(entries(store)[0]).toMatchObject({ title: 'Tea', receipt: kept });
    await saveEntry(store, input({ receipt: null }), lines(store)[0]!);
    expect(entries(store)[0]!.receipt).toBeUndefined();
  });
  it('adds, changes, deletes and brings back', async () => {
    const store = await open();
    await addEntries(store, [input({ title: ' Coffee ', back: 100 })]);
    await settled(store);
    const [coffee] = lines(store);
    expect(coffee).toMatchObject({ title: 'Coffee', minor: 350, day: '2026-12-10', kind: 'food' });
    // What came back can be taken away again.
    await saveEntry(store, input({ title: '', minor: 500, currency: 'JPY' }), coffee!);
    expect(lines(store)[0]).toMatchObject({ title: '', minor: 500, currency: 'JPY' });
    const undo = await removeEntry(store, lines(store)[0]!);
    expect(lines(store)).toEqual([]);
    await undo();
    await settled(store);
    expect(lines(store)).toHaveLength(1);
    await store.close();
  });

  it('adds several at once and takes them back', async () => {
    const store = await open();
    const undo = await addEntries(store, [input(), input({ title: 'Lunch', minor: 1200 })]);
    await settled(store);
    expect(
      lines(store)
        .map(({ title }) => title)
        .sort(),
    ).toEqual(['Coffee', 'Lunch']);
    await undo();
    await settled(store);
    expect(lines(store)).toEqual([]);
    await store.close();
  });

  it('changes what comes again from here on, or only once', async () => {
    const store = await open();
    await addEntries(store, [input({ day: '2026-09-30', repeat: 'month', minor: 1000 })]);
    const at = (day: string) => lines(store).find((line) => line.day === day)!;

    await saveEntry(
      store,
      input({ day: '2026-11-30', repeat: 'month', minor: 1200 }),
      at('2026-11-30'),
    );
    await settled(store);
    expect(days(store)).toEqual([
      '2026-12-30 1200',
      '2026-11-30 1200',
      '2026-10-30 1000',
      '2026-09-30 1000',
    ]);

    await saveEntry(store, input({ day: '2026-10-29', minor: 900 }), at('2026-10-30'), 'once');
    expect(days(store)).toContain('2026-10-29 900');
    expect(days(store)).not.toContain('2026-10-30 1000');

    const once = await removeEntry(store, at('2026-12-30'), 'once');
    expect(days(store)[0]).toBe('2026-11-30 1200');
    await once();
    expect(days(store)[0]).toBe('2026-12-30 1200');

    const ended = await removeEntry(store, at('2026-12-30'));
    expect(days(store, '2027-03-31')[0]).toBe('2026-11-30 1200');
    await ended();
    await settled(store);
    expect(days(store, '2027-01-31')[0]).toBe('2027-01-30 1200');

    // At its first day the whole of it changes, and it can stop coming again.
    await saveEntry(store, input({ day: '2026-11-30', minor: 5 }), at('2026-11-30'));
    expect(days(store, '2027-01-31')[0]).toBe('2026-11-30 5');
    await settled(store);
    await store.close();
  });

  it('keeps the last day of the month when it is changed in a short one', async () => {
    const store = await open();
    await addEntries(store, [input({ day: '2026-10-31', repeat: 'month' })]);
    const november = lines(store).find(({ day }) => day === '2026-11-30')!;
    await saveEntry(store, input({ day: '2026-11-30', repeat: 'month', minor: 7 }), november);
    expect(days(store)).toEqual(['2026-12-31 7', '2026-11-30 7', '2026-10-31 450']);
    await settled(store);
    await store.close();
  });

  it('keeps one limit and takes it away', async () => {
    const store = await open();
    const limit = () => readLimit(store.getSnapshot().records);
    await saveLimit(store, undefined, { minor: 200_000, currency: 'USD' });
    await saveLimit(store, limit(), { minor: 150_050, currency: 'USD' });
    await settled(store);
    expect(limit()).toMatchObject({ minor: 150_050, currency: 'USD' });
    await saveLimit(store, limit(), undefined);
    await settled(store);
    expect(limit()).toBeUndefined();
    await store.close();
  });

  it('takes out only the samples', async () => {
    const store = await open();
    await addEntries(store, [input({ title: 'Mine' })]);
    await addSamples(store, 'zh-Hans');
    expect(hasSamples(store)).toBe(true);
    expect(entries(store).length).toBeGreaterThan(60);
    await settled(store);
    await removeSamples(store);
    await settled(store);
    expect(entries(store).map(({ title }) => title)).toEqual(['Mine']);
    await store.close();
  });
});

describe('what comes again', () => {
  it('keeps to the day of the month, also in a short one', () => {
    expect(daysOf(entry({ repeat: 'month' }), '2026-04-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
    expect(daysOf(entry({ repeat: 'year', day: '2024-02-29' }), '2026-12-31')).toEqual([
      '2024-02-29',
      '2025-02-28',
      '2026-02-28',
    ]);
  });
  it('comes each week, ends, and leaves out a day', () => {
    const weekly = entry({ repeat: 'week', day: '2026-12-01', until: '2026-12-20' });
    expect(daysOf({ ...weekly, except: ['2026-12-08'] }, '2027-01-31')).toEqual([
      '2026-12-01',
      '2026-12-15',
    ]);
  });
});

describe('expenses in trips', () => {
  it('projects edits and removals from Trip without copying bills or exposing private entries', async () => {
    const { device } = await serverDevices({
      directory: app.directory,
      app: 'money',
      types: app.types!,
      personal: app.personal!,
    });
    const trip = device({ directory: 'tupa.trip' });
    const money = device();
    try {
      await addSampleTrips(trip, 'en');
      await trip.sync();
      await money.sync();
      const lines = () => {
        const { records, zones } = money.getSnapshot();
        return readTripLines(records, { zones });
      };
      expect(lines()).toHaveLength(3);
      const bill = trip.getSnapshot().records.find(({ type }) => type === 'tupa.purchase')!;
      const { id, zoneId } = bill;
      const purchase = bill.payload.purchase as { title: string };
      await addEntries(money, [input()]);
      await money.sync();
      await trip.sync();
      expect(trip.getSnapshot().records.some(({ type }) => type === app.directory)).toBe(false);
      await expect(money.write(zoneId, [{ kind: 'remove', id }])).rejects.toThrow();
      await trip.write(zoneId, [
        { kind: 'update', id, patch: { purchase: { ...purchase, title: 'Lunch' } } },
      ]);
      await trip.sync();
      await money.sync();
      await money.sync();
      expect(lines()).toHaveLength(3);
      expect(lines().filter(({ title }) => title === 'Lunch')).toHaveLength(1);
      await trip.write(zoneId, [{ kind: 'remove', id }]);
      await trip.sync();
      await money.sync();
      expect(lines()).toHaveLength(2);
      expect(readEntries(money.getSnapshot().records)).toHaveLength(1);
    } finally {
      await trip.close();
      await money.close();
    }
  });

  it('withdraws a viewer’s Trip shares on removal and reads them once after a fresh invite', async () => {
    const owner = await serverDevices({
      directory: app.directory,
      app: 'money',
      types: app.types!,
      personal: app.personal!,
    });
    const viewer = await owner.companion('viewer@example.test');
    const trip = owner.device({ directory: 'tupa.trip' });
    const money = viewer.device();
    try {
      await addSampleTrips(trip, 'en');
      await trip.sync();
      const { records } = trip.getSnapshot();
      const header = records.find((row) => row.type === 'tupa.trip')!;
      const { zoneId } = header;
      const mia = records.find(
        (row) => row.type === 'tupa.participant' && row.payload.name === 'Mia',
      )!;
      const join = async () => {
        const { link } = await owner.client.invite(zoneId, {
          app: 'trip',
          label: 'Porto',
          recordId: header.id,
          role: 'view',
        });
        await viewer.client.join(link.split('#')[1]!);
        await money.sync();
      };
      const lines = () => {
        const { records, zones } = money.getSnapshot();
        return readTripLines(records, { zones, me: viewer.accountId });
      };
      await addEntries(money, [input()]);
      await money.sync();
      await join();
      expect(lines()).toEqual([]);
      await trip.write(zoneId, [
        { kind: 'update', id: mia.id, patch: { member: viewer.accountId } },
      ]);
      await trip.sync();
      await money.sync();
      const before = lines();
      expect(before).toHaveLength(3);
      await owner.client.removeMember(zoneId, viewer.accountId);
      await money.sync();
      expect(lines()).toEqual([]);
      expect(money.getSnapshot().records.some((row) => row.zoneId === zoneId)).toBe(false);
      expect(readEntries(money.getSnapshot().records)).toHaveLength(1);
      await join();
      await money.sync();
      expect(lines()).toEqual(before);
      expect(readEntries(money.getSnapshot().records)).toHaveLength(1);
    } finally {
      await trip.close();
      await money.close();
    }
  }, 30000);

  it('counts a purchase once per zone even with duplicate headers and replayed records', async () => {
    const store = memoryStore();
    await addSampleTrips(store, 'en');
    await addSampleTrips(store, 'en');
    const { records } = store.getSnapshot();
    const header = records.find(({ type }) => type === 'tupa.trip')!;
    const bill = records.find(({ type }) => type === 'tupa.purchase')!;
    const repeated = [...records, { ...header, id: 'another-header' }, bill];
    const lines = readTripLines(repeated, { zones: {} });
    expect(lines.map(({ minor }) => minor).sort()).toEqual([10500, 10500, 3200, 3200, 900, 900]);
    expect(
      readTripLines(
        records.map((r) => (r === bill ? { ...r, deleted: true } : r)),
        { zones: {} },
      ),
    ).toHaveLength(5);
  });

  it('never falls back to an older charge when its replacement is unreadable', async () => {
    const store = memoryStore();
    await addSampleTrips(store, 'en');
    const { records } = store.getSnapshot();
    const bill = records.find(({ type }) => type === 'tupa.purchase')!;
    const expected = readTripLines(
      records.filter((row) => row !== bill),
      { zones: {} },
    );
    expect(expected).toHaveLength(2);
    const purchase = bill.payload.purchase as { shares: { participant: string; minor: number }[] };
    const first = purchase.shares[0]!;
    for (const replacement of [
      null,
      { ...purchase, shares: [first, first] },
      { ...purchase, shares: [{ ...first, minor: 1 }] },
    ]) {
      const newer = {
        ...bill,
        updatedAt: '9999999999999' + bill.updatedAt.slice(13),
        payload: { purchase: replacement },
      };
      expect(readTripLines([newer, ...records, bill], { zones: {} })).toEqual(expected);
    }
  });

  it('counts what this person owes, whoever paid, once', async () => {
    const store = memoryStore();
    await addSampleTrips(store, 'en');
    const { records } = store.getSnapshot();
    const read = readTripLines(records, { zones: {} });
    expect(read.map(({ minor }) => minor).sort()).toEqual([10_500, 3200, 900]);
    expect(read[0]).toMatchObject({
      kind: 'trip',
      trip: { tripTitle: 'Weekend in Porto', people: 2 },
    });

    // In a trip of someone else only the own part counts, and nothing without knowing which it is.
    const zone = records.find(({ type }) => type === 'tupa.trip')!.zoneId;
    const joined = { [zone]: {} } as never;
    expect(readTripLines(records, { me: 'someone', zones: joined })).toEqual([]);
    const mia = records.map((record) =>
      record.payload.name === 'Mia'
        ? { ...record, payload: { ...record.payload, member: 'mia' } }
        : record,
    );
    expect(readTripLines(mia, { me: 'mia', zones: joined })[0]!.trip!.payer).toBe('Me');

    // A missing local role must not assign someone else's linked expenses to this account.
    const linked = records.map((record) =>
      record.type === 'tupa.participant'
        ? { ...record, payload: { ...record.payload, member: record.id } }
        : record,
    );
    expect(readTripLines(linked, { me: 'unrelated', zones: {} })).toEqual([]);
    const start = read.map(({ day }) => day).sort()[0]!;
    expect(tripNow(records, start)?.title).toBe('Weekend in Porto');
    expect(tripNow(records, '2020-01-01')).toBeUndefined();
  });
});

describe('sums', () => {
  const line = (day: string, minor: number, more: Partial<Line> = {}): Line => ({
    ...{ key: day + minor, day, title: 'Coffee', kind: 'food', minor, currency: 'USD' },
    ...more,
  });
  const again = { entry: entry({ repeat: 'month' }) };

  it('leaves what has no rate in its own currency', () => {
    const all = [line('2026-12-01', 500), line('2026-12-02', 1000, { currency: 'EUR' })];
    expect(sumOf(all, 'USD', noRates)).toEqual({ minor: 500, others: [['EUR', 1000]] });
    expect(sumOf(all, 'USD', () => 1.1)).toEqual({ minor: 1600, others: [] });
    expect(
      byKind([...all, line('2026-12-02', 9000, { kind: 'home' })], 'USD', noRates)[0]!.kind,
    ).toBe('home');
  });
  it('sums in the currency of the first entry', () => {
    const later = entry({ id: '2', currency: 'JPY' });
    expect(mainCurrency([later, entry()], undefined, 'EUR')).toBe('USD');
    expect(mainCurrency([later], 'CNY', 'EUR')).toBe('CNY');
    expect(mainCurrency([], undefined, 'EUR')).toBe('EUR');
  });
  it('finds by name, category and trip', () => {
    const all = [
      line('2026-12-01', 1, { title: 'Café crème' }),
      line('2026-12-02', 2, { kind: 'home' }),
    ];
    const names = (kind: string) => ({ food: 'Eating out', home: 'Home' })[kind] ?? '';
    expect(search(all, 'cafe', names)).toHaveLength(1);
    expect(search(all, 'eating CREME', names)).toHaveLength(1);
    expect(search(all, 'home', names)).toHaveLength(1);
  });

  const today = '2026-12-10';
  const facts = { today, currency: 'USD', rateOf: noRates };
  const limit = { id: '1', zoneId: 'z', minor: 100_000, currency: 'USD' };

  it('takes what is still to come off the limit', () => {
    const all = [line('2026-12-20', 60_000, again), line('2026-12-05', 18_000)];
    const month = monthIn(all, '2026-12', today);
    expect(briefOf(all, month, { ...facts, limit })).toEqual({
      ...{ say: 'left', minor: 22_000, days: 22, perDay: 1000 },
    });
    expect(briefOf(all, month, { ...facts, limit: { ...limit, minor: 70_000 } })).toEqual({
      ...{ say: 'over', minor: 8000 },
    });
    expect(roomOf(lastMonths(all, '2026-12', facts), 60_000, { ...facts, limit })).toBe(100_000);
  });
  it('compares everyday life with the month before, up to the same day', () => {
    const all = [
      line('2026-12-05', 2000),
      line('2026-12-01', 90_000, again),
      line('2026-11-20', 7000),
      line('2026-11-05', 3000),
      line('2026-10-05', 3000),
    ];
    const say = (month: string) => briefOf(all, monthIn(all, month, today), facts);
    expect(say('2026-12')).toEqual({
      ...{ say: 'less', minor: 1000, month: '2026-11', past: false, apart: true },
    });
    expect(say('2026-11')).toMatchObject({ say: 'more', minor: 7000, past: true, apart: false });
    expect(say('2026-10')).toEqual({ say: 'count', count: 1 });
    expect(say('2026-09')).toEqual({ say: 'nothing' });
    // The arch is as large in each month, or two heaps could not be compared.
    const months = lastMonths(all, '2026-11', facts);
    expect(months.map(({ minor }) => minor)).toEqual([3000, 10_000, 92_000]);
    expect(roomOf(months, 0, facts)).toBe(100_000);
    expect(roomOf(months, 9000, facts)).toBe(200_000);
  });
  it('compares one category with the month before', () => {
    const all = [
      line('2026-12-05', 2000),
      line('2026-12-01', 9000, { kind: 'home' }),
      line('2026-11-20', 7000),
      line('2026-11-05', 3000),
    ];
    const say = (kind: Line['kind'], month = '2026-12') => briefOfKind(all, kind, month, facts);
    expect(say('food')).toMatchObject({ say: 'less', minor: 1000, month: '2026-11', past: false });
    expect(say('home')).toBeUndefined();
    expect(say('food', '2026-11')).toBeUndefined();
  });
  it('offers what is written down again and again, with its last price', () => {
    const coffee = (id: string, day: string, more: Partial<Entry> = {}) =>
      entry({ id, day, title: 'Coffee', kind: 'food', minor: Number(id) * 100, ...more });
    const all = [
      coffee('1', '2026-11-20'),
      coffee('3', '2026-12-08', { title: 'coffee' }),
      coffee('2', '2026-12-01'),
      ...['4', '5', '6'].map((id) => coffee(id, '2026-12-02', { title: 'Rent', repeat: 'month' })),
      ...['7', '8', '9'].map((id) => coffee(id, '2026-08-02', { title: 'Ice cream' })),
      ...['7', '8'].map((id) => coffee(id, '2026-12-02', { title: 'Shoes' })),
    ];
    expect(usualOf(all, today)).toEqual([
      { title: 'coffee', minor: 300, currency: 'USD', kind: 'food' },
    ]);
  });
  it('rounds up to a number that is easy to read', () => {
    expect([0, 100, 101, 2400, 5001].map(roundUp)).toEqual([10_000, 100, 200, 5000, 10_000]);
  });
});

it('writes a table that opens in any program, and never a formula', () => {
  const heads = { day: 'Day', name: 'Name', kind: 'For', amount: 'Amount' } as const;
  const trip = { tripId: 't', tripTitle: 'Rome, again', total: 9, people: 2 };
  const table = tableOf(
    [
      line({ day: '2026-12-02', title: '=1+1', minor: 1250, trip }),
      line({ day: '2026-12-01', title: 'The "good" bread', minor: 400 }),
      line({ day: '2026-11-30', title: '', minor: 500, currency: 'JPY' }),
    ],
    { ...heads, currency: 'Currency', trip: 'Trip' },
    (kind) => kind.toUpperCase(),
  );
  expect(table.slice(1).split('\r\n')).toEqual([
    'Day,Name,For,Amount,Currency,Trip',
    '2026-11-30,FOOD,FOOD,500,JPY,',
    '2026-12-01,"The ""good"" bread",FOOD,4,USD,',
    `2026-12-02,'=1+1,FOOD,12.5,USD,"Rome, again"`,
    '',
  ]);
});
const line = (more: Partial<Line>): Line => ({
  ...{ key: 'a', day: '2026-12-01', title: '', kind: 'food', minor: 1, currency: 'USD' },
  ...more,
});
