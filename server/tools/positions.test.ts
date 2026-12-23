import { readFileSync } from 'node:fs';
import type { ChangeSet } from '@tupa/schemas/change-sets';
import { expect, it } from 'vite-plus/test';
import { findPrincipal } from '../auth/credentials';
import { fixture } from '../runtime/test-installation';
import { mayBeIn } from './countries';
import { toolsFor } from './index';
import type { Gap } from './positions';

type Answer = { changeSet: ChangeSet; incomplete?: { note: string; places: Gap[] } };
async function setup() {
  const { platform, client } = await fixture();
  const tools = toolsFor(platform, await findPrincipal(platform, client.credentials.accessToken!));
  const call = async <T = Answer>(name: string, input: object) =>
    (await tools.find((tool) => tool.name === name)!.run(input)) as T;
  const saved = async ({ changeSet }: Answer) => {
    await client.applyChangeSet(changeSet.id);
    const { trips } = await call<{ trips: { id: string }[] }>('list_trips', {});
    return call<{
      trip: { destinations: object[] };
      plans: ({ id: string; title: string } & Record<string, unknown>)[];
      ideas: ({ id: string; title: string } & Record<string, unknown>)[];
      incomplete?: { places: Gap[] };
    }>('get_trip', { trip: trips[0]!.id });
  };
  return { client, call, saved };
}

const timeZone = 'America/Los_Angeles';
const sanDiego = { name: 'San Diego', country: 'US', latitude: 32.7157, longitude: -117.1611 };
const cove = { address: '1100 Coast Blvd, La Jolla, CA', latitude: 32.8504, longitude: -117.2729 };
const day = '2027-01-05';
const trip = { title: 'Weekend', destinations: [sanDiego], timeZone };

it('keeps every position it gets and asks for nothing more', async () => {
  const { call, saved } = await setup();
  const plan = { title: 'La Jolla Cove', kind: 'activity', day, ...cove };
  const flight = {
    title: 'Flight',
    kind: 'flight',
    day,
    latitude: 37.6189,
    longitude: -122.375,
    carrier: 'United',
    price: { amount: 129.5, currency: 'USD' },
  };
  const idea = { title: 'Zoo', kind: 'activity', latitude: 32.7353, longitude: -117.149 };
  const answer = await call('propose_trip', { ...trip, plans: [plan, flight], ideas: [idea] });
  expect(answer).not.toHaveProperty('incomplete');
  const read = await saved(answer);
  expect(read.trip.destinations).toEqual([sanDiego]);
  expect(read.plans).toMatchObject([plan, flight]);
  expect(read.ideas).toMatchObject([idea]);
  expect(read).not.toHaveProperty('incomplete');
});

it('names what is missing, takes it before saving, and never insists', async () => {
  const { client, call, saved } = await setup();
  const first = await call('propose_trip', {
    ...trip,
    destinations: [{ name: 'San Diego' }, { name: 'Tijuana', country: 'MX' }],
    plans: [
      { title: 'Tacos', kind: 'meal', day, time: '19:00' },
      { title: 'Free afternoon', kind: 'activity', day },
    ],
    ideas: [{ title: 'Zoo' }],
  });
  const { id, items } = first.changeSet;
  const place = ['latitude', 'longitude'];
  expect(first.incomplete!.places).toEqual([
    { ref: 'd1', title: 'San Diego', missing: ['country', ...place] },
    { ref: 'd2', title: 'Tijuana', missing: ['timeZone', ...place] },
    { ref: 'p3', title: 'Tacos', day, missing: ['address', ...place] },
    { ref: 'p4', title: 'Free afternoon', day, missing: place },
    { ref: 'p5', title: 'Zoo', missing: place },
  ]);
  const second = await call('complete_proposal', {
    id,
    places: [
      { ref: 'd1', country: 'US', latitude: 32.7157, longitude: -117.1611 },
      { ref: 'd2', timeZone: 'America/Tijuana', latitude: 32.5149, longitude: -117.0382 },
      { ref: 'p3', ...cove },
      { ref: 'p5', latitude: 32.7353, longitude: -117.149 },
    ],
  });
  expect(second.changeSet).toEqual({ ...first.changeSet, id, items });
  expect(second.incomplete!.places.map(({ title }) => title)).toEqual(['Free afternoon']);

  const bad = (places: object[]) => call('complete_proposal', { id, places });
  await expect(bad([{ ref: 'p99', address: 'Nowhere' }])).rejects.toThrow('unknown_ref');
  await expect(bad([{ ref: 'p3', latitude: 1 }])).rejects.toThrow('latitude and longitude');
  await expect(bad([{ ref: 'p3', title: 'Other' }])).rejects.toThrow();

  const read = await saved(second);
  expect(read.trip.destinations).toMatchObject([sanDiego, { timeZone: 'America/Tijuana' }]);
  expect(read.plans.find(({ title }) => title === 'Tacos')).toMatchObject({
    ...cove,
    time: '19:00',
  });
  expect(read.ideas[0]).toMatchObject({ latitude: 32.7353 });
  // The person decided. Nothing may slip in afterwards.
  await expect(bad([{ ref: 'p3', ...cove }])).rejects.toThrow('change_set_applied');
  await client.undoChangeSet(id);
});

it('completes a trip that was saved without positions', async () => {
  const { client, call, saved } = await setup();
  const bare = await saved(
    await call('propose_trip', {
      ...trip,
      destinations: [{ name: 'San Diego', detail: 'California' }],
      plans: [
        { title: 'Hotel', kind: 'stay', day, room: '512', provider: 'Booking.com', notes: 'Late' },
      ],
    }),
  );
  expect(bare.incomplete!.places.map(({ title }) => title)).toEqual(['San Diego', 'Hotel']);
  const { trips } = await call<{ trips: { id: string }[] }>('list_trips', {});
  const answer = await call('propose_trip_changes', {
    trip: trips[0]!.id,
    destinations: [sanDiego],
    change: [{ id: bare.plans[0]!.id, ...cove }],
  });
  expect(answer).not.toHaveProperty('incomplete');
  // The person sees what changes.
  expect(answer.changeSet.items.map(({ detail }) => detail)).toEqual([
    'San Diego',
    `${day} · ${cove.address} · 32.8504, -117.2729`,
  ]);
  const full = await saved(answer);
  expect(full.trip.destinations).toEqual([{ ...sanDiego, detail: 'California' }]);
  // An edit once dropped the fields that the tools did not know.
  expect(full.plans).toMatchObject([{ ...cove, room: '512', provider: 'Booking.com' }]);
  expect(full).not.toHaveProperty('incomplete');
  await client.undoChangeSet(answer.changeSet.id);
});

it('fills gaps and wrong positions, and leaves alone what the person may have read', async () => {
  const { call, saved } = await setup();
  const plan = { title: 'Tacos', kind: 'meal', day, ...cove };
  const far = { latitude: -33.4489, longitude: -70.6693 };
  const other = { address: 'Elsewhere', latitude: 32.7, longitude: -117.2 };
  const { changeSet } = await call('propose_trip', {
    ...trip,
    plans: [plan, { ...plan, title: 'Zoo', kind: 'activity', ...far }],
  });
  await call('complete_proposal', {
    id: changeSet.id,
    places: [
      { ref: 'd1', country: 'MX', timeZone: 'America/Tijuana', latitude: 32.5, longitude: -117 },
      { ref: 'p3', ...other },
      { ref: 'p4', ...other },
    ],
  });
  const first = await saved({ changeSet });
  expect(first.trip.destinations).toEqual([{ ...sanDiego, timeZone: 'America/Tijuana' }]);
  const zoo = { title: 'Zoo', ...other, address: cove.address };
  for (const one of [plan, zoo])
    expect(first.plans.find(({ title }) => title === one.title)).toMatchObject(one);

  // The destinations of a saved trip count as well.
  const { trips } = await call<{ trips: { id: string }[] }>('list_trips', {});
  const added = await call('propose_trip_changes', {
    trip: trips[0]!.id,
    addIdeas: [{ title: 'Beach', ...far }],
  });
  const [gap] = added.incomplete!.places;
  expect(gap!.wrong).toBeDefined();
  const { id } = added.changeSet;
  const fix = (position: object) =>
    call('complete_proposal', { id, places: [{ ref: gap!.ref, ...position }] });
  expect((await fix({ latitude: -33, longitude: -70 })).incomplete!.places).toEqual([gap]);
  expect(await fix({ latitude: 32.7, longitude: -117.25 })).not.toHaveProperty('incomplete');
});

it('notices positions that cannot be right', async () => {
  const { call } = await setup();
  const wrong = async (destination: object, plans: object[] = []) =>
    (
      await call('propose_trip', { ...trip, destinations: [destination], plans })
    ).incomplete?.places.map((gap) => gap.wrong);
  // 圣地亚哥 is Santiago de Chile as well.
  const santiago = { latitude: -33.4489, longitude: -70.6693 };
  expect(await wrong({ ...sanDiego, ...santiago })).toEqual(['This position is not in US.']);
  expect(await wrong({ ...sanDiego, longitude: 117.1611 })).toEqual([
    'This position is not in US.',
  ]);
  expect(
    await wrong({ name: 'San Diego', country: 'CL', ...santiago, timeZone: 'Asia/Tokyo' }),
  ).toEqual(['This position is far from Asia/Tokyo.']);
  const plan = { title: 'Zoo', kind: 'activity', day };
  expect(await wrong(sanDiego, [{ ...plan, ...santiago }])).toEqual([
    'This position is far from every destination.',
  ]);
  // Without a position of the destination, its country still tells.
  const named = { name: 'San Diego', country: 'US' };
  expect(await wrong(named, [{ ...plan, ...santiago }])).toEqual([
    undefined,
    'This position is far from every destination.',
  ]);
  expect(await wrong(named, [{ ...plan, ...cove }])).toEqual([undefined]);
  // The middle of the city is no help on a map, and neither is one position for everything.
  const { latitude, longitude } = sanDiego;
  expect(await wrong(sanDiego, [{ ...plan, latitude, longitude }])).toEqual([
    'This is the position of the city. Give the one of this place.',
  ]);
  const together = (...addresses: (string | undefined)[]) =>
    wrong(
      sanDiego,
      addresses.map((address, i) => ({ ...plan, title: `Stop ${i}`, ...cove, address })),
    );
  expect(await together('1 A St', '2 B St')).toHaveLength(2);
  expect(await together(undefined, undefined, undefined)).toHaveLength(3);
  // A hotel and its restaurant do share one.
  expect(await together('1 A St', '1 A St')).toBeUndefined();
  // A flight starts far away.
  expect(
    await wrong(sanDiego, [{ ...plan, kind: 'flight', latitude: 31.14, longitude: 121.8 }]),
  ).toBeUndefined();
});

it('accepts every city in its own country', () => {
  const file = new URL('../../packages/app-web/src/world/cities.txt', import.meta.url);
  const [, ...rows] = readFileSync(file, 'utf8').trimEnd().split('\n');
  const outside = rows.filter((row) => {
    const [, country, , latitude, longitude] = row.split('\t');
    return !mayBeIn(country!, Number(latitude), Number(longitude));
  });
  expect(outside).toEqual([]);
  expect(mayBeIn('FJ', -16.8, -179.9)).toBe(true);
  expect(mayBeIn('FJ', -16.8, 150)).toBe(false);
});
