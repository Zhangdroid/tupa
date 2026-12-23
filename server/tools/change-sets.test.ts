import type { ChangeSet } from '@tupa/schemas/change-sets';
import { TupaClient } from '@tupa/sdk';
import { expect, it, vi } from 'vite-plus/test';
import { findPrincipal } from '../auth/credentials';
import { day } from '../core/platform';
import { fixture } from '../runtime/test-installation';
import { toolsFor } from './index';

const trip = {
  title: 'Weekend',
  destinations: [{ name: 'San Diego' }],
  timeZone: 'America/Los_Angeles',
};
async function setup() {
  const base = await fixture();
  const { platform, client } = base;
  const tools = async (token = client.credentials.accessToken!) =>
    toolsFor(platform, await findPrincipal(platform, token));
  const call = async (name: string, input: object, token?: string) =>
    (await (await tools(token)).find((tool) => tool.name === name)!.run(input)) as {
      changeSet: ChangeSet;
      trips: { id: string }[];
    };
  const count = async (sql = 'SELECT count(*) AS n FROM records') =>
    (await platform.db.all<{ n: number }>(sql))[0]!.n;
  const newTrip = async () => {
    const { changeSet } = await call('propose_trip', trip);
    await client.applyChangeSet(changeSet.id);
    return (await call('list_trips', {})).trips[0]!.id;
  };
  return { ...base, tools, call, count, newTrip };
}

it('offers tools only to credentials that may reach every space', async () => {
  const { post, client, tools } = await setup();
  const names = async (token?: string) => (await tools(token)).map((tool) => tool.name);
  expect(await names()).toEqual([
    'list_trips',
    'get_trip',
    'propose_trip',
    'propose_trip_changes',
    'complete_proposal',
    'propose_expenses',
  ]);
  const { zoneId } = await client.account();
  expect(await names((await post('me/tokens', { scope: 'read' })).token)).toEqual([
    'list_trips',
    'get_trip',
  ]);
  expect(await names((await post('me/tokens', { scope: 'write', zoneId })).token)).toEqual([]);
});

it('saves everything or nothing when the zone changes in between', async () => {
  const { platform, client, call, newTrip, transport } = await setup();
  const id = await newTrip();
  const { changeSet } = await call('propose_trip_changes', {
    trip: id,
    title: 'Long weekend',
    addIdeas: [{ title: 'Zoo' }],
  });
  const titles = async () =>
    (
      await platform.db.all<{ title: string }>(
        `SELECT coalesce(json_extract(doc,'$.payload.title'),json_extract(doc,'$.payload.name')) AS title
       FROM records WHERE deleted=0 AND type IN ('tupa.trip','tupa.place') ORDER BY type DESC`,
      )
    ).map((row) => row.title);
  // Another device edits the trip after the edits were checked, before they are saved.
  const batch = platform.db.batch.bind(platform.db);
  let raced = false;
  const spy = vi.spyOn(platform.db, 'batch').mockImplementation(async (statements) => {
    if (!raced && statements[0]![0].includes('change_set_guard')) {
      raced = true;
      const saved = await transport(`https://example.test/v1/records/${id}`, {
        method: 'PATCH',
        headers: {
          Authorization: 'Bearer ' + client.credentials.accessToken,
          'Content-Type': 'application/json',
          'X-Zone-Id': changeSet.zoneId,
        },
        body: JSON.stringify({ patch: { title: 'Renamed by hand' } }),
      });
      expect(saved.status).toBe(200);
    }
    return batch(statements);
  });
  await expect(client.applyChangeSet(changeSet.id)).rejects.toThrow('changed_since');
  expect(raced).toBe(true);
  spy.mockRestore();
  expect(await titles()).toEqual(['Renamed by hand']);
  expect((await client.changeSet(changeSet.id)).status).toBe('proposed');
});

it('expires, dismisses and lists proposals', async () => {
  const { platform, client, call, count } = await setup();
  const old = (await call('propose_trip', trip)).changeSet;
  const refused = (await call('propose_trip', trip)).changeSet;
  expect(await client.dismissChangeSet(refused.id)).toMatchObject({
    status: 'dismissed',
    items: [],
  });
  await expect(client.applyChangeSet(refused.id)).rejects.toThrow('change_set_dismissed');
  const first = await client.changeSets({ limit: 1 });
  expect(first.items.map(({ id }) => id)).toEqual([refused.id]);
  expect((await client.changeSets({ before: first.next! })).items.map(({ id }) => id)).toEqual([
    old.id,
  ]);
  expect(old.expiresAt - old.createdAt).toBe(day);
  // The sign-in would end first, so move the end of the proposal instead of the clock.
  await platform.db.run('UPDATE change_sets SET expires=? WHERE id=?', Date.now(), old.id);
  expect((await client.changeSet(old.id)).status).toBe('expired');
  await expect(client.applyChangeSet(old.id)).rejects.toThrow('change_set_expired');
  expect(await count()).toBe(0);
});

it('refuses what the app could not show, before anyone is asked', async () => {
  const { call, count, newTrip } = await setup();
  const id = await newTrip();
  const sets = await count('SELECT count(*) AS n FROM change_sets');
  const plan = { title: 'Dinner', kind: 'meal', day: '2027-01-05' };
  const expense = { title: 'Dinner', day: '2027-01-05', amount: 10, currency: 'USD' };
  for (const [name, input, code] of [
    [
      'propose_trip',
      { ...trip, startDay: '2027-01-05', endDay: '2027-01-01' },
      'invalid_trip_dates',
    ],
    [
      'propose_trip_changes',
      { trip: id, addPlans: [{ ...plan, endTime: '20:00' }] },
      'end_needs_a_start_time',
    ],
    ['propose_trip_changes', { trip: id, remove: [id] }, 'plan_not_found'],
    ['propose_trip_changes', { trip: id }, 'nothing_to_change'],
    [
      'propose_expenses',
      { trip: id, expenses: [{ ...expense, paidBy: 'Nobody' }] },
      'unknown_person',
    ],
    [
      'propose_expenses',
      { trip: id, expenses: [{ ...expense, amount: 10.5, currency: 'JPY' }] },
      'invalid_amount',
    ],
  ] as const)
    await expect(call(name, input)).rejects.toThrow(code);
  await expect(call('propose_trip', { ...trip, timeZone: 'Mars/Olympus' })).rejects.toThrow();
  expect(await count('SELECT count(*) AS n FROM change_sets')).toBe(sets);
});

it('keeps other people and their trips out', async () => {
  const { platform, call, newTrip, transport } = await setup();
  const id = await newTrip();
  const { changeSet } = await call('propose_trip', trip);
  const other = new TupaClient(platform.origin, undefined, transport);
  await other.register('other@example.test', 'only a disposable fixture');
  const token = other.credentials.accessToken!;
  expect((await call('list_trips', {}, token)).trips).toEqual([]);
  await expect(call('get_trip', { trip: id }, token)).rejects.toThrow('trip_not_found');
  await expect(other.applyChangeSet(changeSet.id)).rejects.toThrow('change_set_not_found');
  expect((await other.changeSets()).items).toEqual([]);
});

it('writes the records that Trip reads', async () => {
  const { platform, client, call, newTrip } = await setup();
  const id = await newTrip();
  const plans = [
    { title: 'Dinner', kind: 'meal', day: '2027-01-05', time: '22:00', endTime: '00:30' },
    { title: 'Zoo', kind: 'activity', day: '2027-01-06', status: 'maybe' },
    {
      title: 'Flight',
      kind: 'flight',
      day: '2027-01-07',
      time: '09:00',
      endTime: '17:20',
      endTimeZone: 'America/New_York',
      number: 'UA 1',
    },
  ];
  const ideas = [{ title: 'Whales', notes: 'Until April' }];
  const added = await call('propose_trip_changes', { trip: id, addPlans: plans, addIdeas: ideas });
  await client.applyChangeSet(added.changeSet.id);
  const paid = { title: 'Dinner', day: '2027-01-05', amount: 42.55, currency: 'USD' };
  const { changeSet } = await call('propose_expenses', { trip: id, expenses: [paid] });
  await client.applyChangeSet(changeSet.id);
  const rows = await platform.db.all<{ type: string; payload: string }>(
    `SELECT type,json_extract(doc,'$.payload') AS payload FROM records WHERE zone=? ORDER BY rowid`,
    changeSet.zoneId,
  );
  const timeZone = 'America/Los_Angeles';
  const [header, person, ...rest] = rows.map(({ type, payload }) => [type, JSON.parse(payload)]);
  expect(header).toEqual([
    'tupa.trip',
    {
      title: 'Weekend',
      tripV1: { destination: 'San Diego', destinations: [{ name: 'San Diego' }], timeZone },
    },
  ]);
  expect(person).toEqual(['tupa.participant', { name: 'owner' }]);
  expect(rest).toEqual([
    [
      'tupa.event',
      {
        title: 'Dinner',
        start: '2027-01-06T06:00:00.000Z',
        end: '2027-01-06T08:30:00.000Z',
        itineraryV1: { kind: 'meal', timeZone },
      },
    ],
    [
      'tupa.event',
      {
        title: 'Zoo',
        start: '2027-01-06T20:00:00.000Z',
        anytime: true,
        itineraryV1: { kind: 'activity', timeZone, status: 'maybe' },
      },
    ],
    [
      'tupa.booking',
      {
        title: 'Flight',
        start: '2027-01-07T17:00:00.000Z',
        end: '2027-01-07T22:20:00.000Z',
        itineraryV1: { kind: 'flight', timeZone, endTimeZone: 'America/New_York', number: 'UA 1' },
      },
    ],
    ['tupa.place', { name: 'Whales', kind: 'activity', notes: 'Until April' }],
    [
      'tupa.purchase',
      {
        purchase: {
          title: 'Dinner',
          day: '2027-01-05',
          currency: 'USD',
          totalMinor: 4255,
          payer: expect.any(String),
          shares: [{ participant: expect.any(String), minor: 4255 }],
        },
      },
    ],
  ]);
});

it('says what comes next where the trip is, and what was spent', async () => {
  const { client, call, newTrip } = await setup();
  const trip = await newTrip();
  const { changeSet: plans } = await call('propose_trip_changes', {
    trip,
    addPlans: [
      { title: 'Long ago', kind: 'meal', day: '2020-01-05', time: '08:00' },
      { title: 'Lunch', kind: 'meal', day: '2099-01-05', time: '12:00' },
      { title: 'Dinner', kind: 'meal', day: '2099-01-05', time: '19:00' },
    ],
  });
  await client.applyChangeSet(plans.id);
  const paid = { day: '2027-01-05', paidBy: 'Me' };
  const { people } = (await call('get_trip', { trip })) as never as { people: { name: string }[] };
  const { changeSet: expenses } = await call('propose_expenses', {
    trip,
    expenses: [
      { ...paid, paidBy: people[0]!.name, title: 'Taxi', amount: 10.1, currency: 'USD' },
      { ...paid, paidBy: people[0]!.name, title: 'Tea', amount: 0.2, currency: 'USD' },
      { ...paid, paidBy: people[0]!.name, title: 'Map', amount: 300, currency: 'JPY' },
    ],
  });
  await client.applyChangeSet(expenses.id);
  const local = (at: number) =>
    new Date(at).toLocaleString('sv-SE', { timeZone: 'America/Los_Angeles' }).slice(0, 16);
  const before = local(Date.now());
  const read = (await call('get_trip', { trip })) as never as {
    now: { day: string; time: string };
  };
  // The minute may change in between.
  expect([before, local(Date.now())]).toContain(`${read.now.day} ${read.now.time}`);
  expect(read).toMatchObject({
    now: { timeZone: 'America/Los_Angeles' },
    next: { title: 'Lunch', time: '12:00' },
    spent: [
      { amount: '10.30', currency: 'USD' },
      { amount: '300', currency: 'JPY' },
    ],
  });
});

it('changes, schedules and removes, and one undo restores all of it', async () => {
  const { platform, client, call, newTrip } = await setup();
  const trip = await newTrip();
  const added = await call('propose_trip_changes', {
    trip,
    addPlans: [
      { title: 'Tacos', kind: 'meal', day: '2027-01-05', time: '22:00', endTime: '00:30' },
      { title: 'Zoo', kind: 'activity', day: '2027-01-06' },
    ],
    addIdeas: [{ title: 'Whales' }],
  });
  await client.applyChangeSet(added.changeSet.id);
  const live = async () =>
    (
      await platform.db.all<{ payload: string }>(
        `SELECT json_extract(doc,'$.payload') AS payload FROM records
         WHERE zone=? AND deleted=0 ORDER BY id`,
        added.changeSet.zoneId,
      )
    ).map(({ payload }) => JSON.parse(payload) as Record<string, unknown>);
  const before = await live();
  const { plans, ideas } = (await call('get_trip', { trip })) as unknown as Record<
    'plans' | 'ideas',
    { id: string; title: string }[]
  >;
  const id = (title: string) => [...plans, ...ideas].find((one) => one.title === title)!.id;
  const { changeSet } = await call('propose_trip_changes', {
    trip,
    title: 'Long weekend',
    change: [
      { id: id('Tacos'), day: '2027-01-06' },
      { id: id('Whales'), day: '2027-01-07', time: '10:00' },
    ],
    remove: [id('Zoo')],
  });
  expect(changeSet.items.map(({ action, title, detail }) => [action, title, detail])).toEqual([
    ['update', 'Long weekend', undefined],
    ['remove', 'Zoo', '2027-01-06'],
    [
      'update',
      'Tacos',
      '2027-01-05 22:00 – 2027-01-06 00:30 → 2027-01-06 22:00 – 2027-01-07 00:30',
    ],
    ['remove', 'Whales', undefined],
    ['create', 'Whales', '2027-01-07 10:00'],
  ]);
  await client.applyChangeSet(changeSet.id);
  expect((await live()).map((one) => one.title ?? one.name)).toEqual(
    expect.arrayContaining(['Long weekend', 'Tacos', 'Whales', 'owner']),
  );
  await client.undoChangeSet(changeSet.id);
  expect(await live()).toEqual(before);
});

it('moves the end of a plan with its start, but not the end of a stay', async () => {
  const { client, call, newTrip } = await setup();
  const trip = await newTrip();
  const day = '2027-01-05';
  const { changeSet } = await call('propose_trip_changes', {
    trip,
    addPlans: [
      { title: 'Temple', kind: 'activity', day, time: '09:30', endTime: '11:00' },
      { title: 'Tacos', kind: 'meal', day, time: '22:00', endTime: '00:30' },
      {
        ...{ title: 'Hotel', kind: 'stay', day, time: '15:00' },
        ...{ endDay: '2027-01-07', endTime: '10:00' },
      },
    ],
  });
  await client.applyChangeSet(changeSet.id);
  const { plans } = (await call('get_trip', { trip })) as unknown as {
    plans: { id: string; title: string }[];
  };
  const at = (title: string, time: string) => ({
    id: plans.find((one) => one.title === title)!.id,
    time,
  });
  const moved = await call('propose_trip_changes', {
    trip,
    change: [at('Temple', '20:00'), at('Tacos', '18:00'), at('Hotel', '18:00')],
  });
  expect(moved.changeSet.items.map(({ detail }) => detail?.split(' → ')[1])).toEqual([
    '2027-01-05 20:00 – 21:30',
    '2027-01-05 18:00 – 20:30',
    '2027-01-05 18:00 – 2027-01-07 10:00',
  ]);
  const named = await call('propose_trip_changes', {
    trip,
    change: [{ ...at('Temple', '10:00'), endTime: '11:00' }],
  });
  expect(named.changeSet.items[0]!.detail).toContain('→ 2027-01-05 10:00 – 11:00');
});

it('puts a new proposal in the place of one that is not saved yet', async () => {
  const { client, call, newTrip } = await setup();
  const id = await newTrip();
  const price = { amount: 40, currency: 'EUR' };
  const dinner = { title: 'Dinner', kind: 'meal', day: '2027-01-05', time: '19:00', price };
  const propose = async (time: string, replaces?: string) =>
    (
      await call('propose_trip_changes', {
        trip: id,
        addPlans: [{ ...dinner, time }],
        ...(replaces ? { replaces } : {}),
      })
    ).changeSet;
  const first = await propose('19:00');
  // What cannot be proposed leaves the old one alone.
  await expect(propose('99:00', first.id)).rejects.toThrow();
  expect((await client.changeSet(first.id)).status).toBe('proposed');
  const second = await propose('20:00', first.id);
  expect((await client.changeSet(first.id)).status).toBe('dismissed');
  expect(second.items[0]!.detail).toBe('2027-01-05 20:00 · 40 EUR');
  await client.applyChangeSet(second.id);
  await expect(propose('21:00', second.id)).rejects.toThrow('change_set_applied');
  await expect(propose('21:00', id)).rejects.toThrow('change_set_not_found');
});
