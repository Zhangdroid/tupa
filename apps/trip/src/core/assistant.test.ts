/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import type { ChangeSet } from '@tupa/schemas/change-sets';
import { TupaClient } from '@tupa/sdk';
import { sqliteDriver } from '@tupa/sdk/offline';
import { replicaStore } from '@tupa/app-web/records/replica';
import { expect, it } from 'vite-plus/test';
import { findPrincipal } from '../../../../server/auth/credentials';
import { fixture } from '../../../../server/runtime/test-installation';
import { toolsFor } from '../../../../server/tools';
import { savePurchase, saveStop, settle } from './actions';
import { readTrip, readTrips } from './model';
import { transfers } from './money';

/** A phone with Trip, and an assistant that uses the tools of the same server. */
async function setup() {
  const { platform, client, transport } = await fixture();
  const store = replicaStore({
    db: sqliteDriver(new DatabaseSync(':memory:')),
    client: new TupaClient(platform.origin, client.credentials, transport),
    account: { origin: platform.origin, accountId: (await client.account()).id },
    directory: 'tupa.trip',
    interval: 0,
  });
  const tools = toolsFor(platform, await findPrincipal(platform, client.credentials.accessToken!));
  const call = async <T = { changeSet: ChangeSet }>(name: string, input: object) =>
    (await tools.find((tool) => tool.name === name)!.run(input)) as T;
  const sync = async () => {
    await store.sync();
    expect(store.getSnapshot()).toMatchObject({ sync: 'synced', pending: 0 });
  };
  const trips = () => readTrips(store.getSnapshot().records);
  const trip = () => readTrip(store.getSnapshot().records, trips()[0]!.record.id)!;
  const apply = async (name: string, input: object) => {
    const { changeSet } = await call(name, input);
    const saved = await client.applyChangeSet(changeSet.id);
    await sync();
    return saved;
  };
  return { client, store, tools, call, sync, trips, trip, apply };
}

const zone = 'America/Los_Angeles';
const sanDiego = {
  title: 'San Diego 2027',
  destinations: [{ name: 'San Diego', detail: 'California, United States', country: 'US' }],
  startDay: '2027-01-05',
  endDay: '2027-01-08',
  timeZone: zone,
  currency: 'USD',
  people: ['Mia'],
  plans: [
    {
      title: 'Hotel in Little Italy',
      kind: 'stay',
      day: '2027-01-05',
      time: '15:00',
      endDay: '2027-01-08',
      endTime: '11:00',
    },
    {
      title: 'La Jolla Cove',
      kind: 'activity',
      day: '2027-01-06',
      time: '09:30',
      place: 'La Jolla',
    },
    { title: 'Late tacos', kind: 'meal', day: '2027-01-06', time: '22:30', endTime: '00:30' },
    { title: 'Balboa Park', kind: 'activity', day: '2027-01-07', status: 'maybe' },
  ],
  ideas: [{ title: 'Whale watching', notes: 'Season until April' }, { title: 'The zoo' }],
};

it('puts a discussed trip into the app after the person accepts it, and takes it back', async () => {
  const { client, call, sync, trips, trip } = await setup();
  const { changeSet } = await call('propose_trip', sanDiego);
  expect(changeSet).toMatchObject({ app: 'trip', status: 'proposed', title: 'San Diego 2027' });
  expect(changeSet.items.map(({ title, detail }) => [title, detail])).toEqual([
    ['San Diego 2027', 'San Diego · 2027-01-05 – 2027-01-08'],
    ['owner', undefined],
    ['Mia', undefined],
    ['Hotel in Little Italy', '2027-01-05 15:00 – 2027-01-08 11:00'],
    ['La Jolla Cove', '2027-01-06 09:30 · La Jolla'],
    ['Late tacos', '2027-01-06 22:30 – 00:30'],
    ['Balboa Park', '2027-01-07 · ?'],
    ['Whale watching', 'Season until April'],
    ['The zoo', undefined],
  ]);
  await sync();
  expect(trips()).toEqual([]);

  expect((await client.applyChangeSet(changeSet.id)).status).toBe('applied');
  await sync();
  const { days, ideas, people, details } = trip();
  expect(details).toMatchObject({
    destination: 'San Diego, California, United States',
    currency: 'USD',
  });
  expect(people.map(({ payload }) => payload.name)).toEqual(['owner', 'Mia']);
  expect(
    days.map(({ day, stops }) => [
      day,
      stops.map(({ record }) => [record.type, record.payload.title]),
    ]),
  ).toEqual([
    ['2027-01-05', [['tupa.booking', 'Hotel in Little Italy']]],
    [
      '2027-01-06',
      [
        ['tupa.event', 'La Jolla Cove'],
        ['tupa.event', 'Late tacos'],
      ],
    ],
    ['2027-01-07', [['tupa.event', 'Balboa Park']]],
    ['2027-01-08', []],
  ]);
  expect(days[0]!.stops[0]!.endDay).toBe('2027-01-08');
  expect(days[1]!.stops[1]!.endDay).toBe('2027-01-07');
  expect(days[2]!.stops[0]!.record.payload.anytime).toBe(true);
  expect(ideas.map(({ payload }) => payload.name)).toEqual(['Whale watching', 'The zoo']);

  // A lost answer is repeated without a second trip.
  await client.applyChangeSet(changeSet.id);
  await sync();
  expect(trips()).toHaveLength(1);

  expect((await client.undoChangeSet(changeSet.id)).status).toBe('undone');
  await client.undoChangeSet(changeSet.id);
  await sync();
  expect(trips()).toEqual([]);
  await expect(client.applyChangeSet(changeSet.id)).rejects.toThrow('change_set_undone');
});

it('writes a plan exactly as the app does', async () => {
  const { store, trip, sync, apply } = await setup();
  await apply('propose_trip', { ...sanDiego, plans: [], ideas: [] });
  const details = {
    address: '600 Front St',
    status: 'booked' as const,
    confirmation: 'ABC123',
    link: 'https://example.test/booking',
    number: 'UA 123',
    seat: '12A',
    latitude: 32.7,
    longitude: -117.1,
    carrier: 'United',
  };
  const input = {
    title: 'Flight home',
    kind: 'flight' as const,
    day: '2027-01-08',
    time: '16:00',
    endTime: '17:40',
    place: 'SAN – SFO',
    notes: 'Gate opens at 15:20',
  };
  await apply('propose_trip_changes', {
    trip: trip().record.id,
    addPlans: [{ ...input, ...details, price: { amount: 129.5, currency: 'USD' } }],
  });
  const price = { minor: 12950, currency: 'USD' };
  await saveStop(store, trip(), { ...input, details: { ...details, price } });
  await sync();
  const [a, b] = trip().days.at(-1)!.stops;
  expect(a!.record.type).toBe(b!.record.type);
  expect(a!.record.payload).toEqual(b!.record.payload);

  const { people } = trip();
  const purchase = { title: 'Tacos', day: '2027-01-06', currency: 'USD' };
  await apply('propose_expenses', {
    trip: trip().record.id,
    expenses: [{ ...purchase, amount: 42.55, paidBy: 'mia' }],
  });
  await savePurchase(store, trip().zoneId, {
    ...purchase,
    minor: 4255,
    payer: people[1]!.id,
    sharedBy: people.map(({ id }) => id),
  });
  await sync();
  const [c, d] = trip().purchases;
  expect(c!.payload).toEqual(d!.payload);
});

it('changes, schedules and removes, and restores all of it with one undo', async () => {
  const { client, call, sync, trip, apply } = await setup();
  await apply('propose_trip', sanDiego);
  const shape = () => {
    const { title, details, days, ideas } = trip();
    return [
      title,
      details,
      days.map(({ stops }) => stops.map(({ record }) => record.payload)),
      ideas.map(({ payload }) => payload),
    ];
  };
  const before = shape();
  const view = await call<{
    plans: { id: string; title: string }[];
    ideas: { id: string; title: string }[];
    people: { name: string; isUser?: boolean }[];
  }>('get_trip', { trip: trip().record.id });
  expect(view.people).toMatchObject([{ name: 'owner', isUser: true }, { name: 'Mia' }]);
  const id = (title: string) =>
    [...view.plans, ...view.ideas].find((record) => record.title === title)!.id;
  const saved = await apply('propose_trip_changes', {
    trip: trip().record.id,
    endDay: '2027-01-09',
    change: [
      { id: id('Late tacos'), time: '20:00', endTime: null, place: 'Barrio Logan' },
      { id: id('Whale watching'), day: '2027-01-08', time: '10:00' },
    ],
    remove: [id('Balboa Park'), id('The zoo')],
  });
  expect(saved.items.find(({ title }) => title === 'Late tacos')!.detail).toBe(
    '2027-01-06 22:30 – 2027-01-07 00:30 → 2027-01-06 20:00 · Barrio Logan',
  );
  expect(trip().days.map(({ stops }) => stops.map(({ record }) => record.payload.title))).toEqual([
    ['Hotel in Little Italy'],
    ['La Jolla Cove', 'Late tacos'],
    [],
    ['Whale watching'],
    [],
  ]);
  expect(trip().days[1]!.stops[1]!.record.payload.end).toBeUndefined();
  expect(trip().ideas).toEqual([]);
  await client.undoChangeSet(saved.id);
  await sync();
  expect(shape()).toEqual(before);
});

it('never undoes over a later edit, and keeps settled money', async () => {
  const { client, store, trip, sync, apply } = await setup();
  const created = await apply('propose_trip', sanDiego);
  const money = await apply('propose_expenses', {
    trip: trip().record.id,
    expenses: [{ title: 'Zoo', day: '2027-01-07', amount: 100, currency: 'USD' }],
  });
  // The new trip holds something that is not part of the first set.
  await expect(client.undoChangeSet(created.id)).rejects.toThrow('changed_since');
  const [transfer] = transfers(
    trip().purchases.map(({ id, payload }) => ({ id, purchase: payload.purchase })),
    [],
  );
  await settle(store, trip().zoneId, transfer!, '2027-01-08');
  await sync();
  await expect(client.undoChangeSet(money.id)).rejects.toThrow('repayment_exists');
  expect(trip().purchases).toHaveLength(1);
});
