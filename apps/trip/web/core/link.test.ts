/// <reference types="node" />
import { deflateRawSync } from 'node:zlib';
import { memoryStore } from '@tupa/app-web/records';
import { expect, it } from 'vite-plus/test';
import { addTask, createTrip, nextTime } from './actions';
import {
  addExpenses,
  addStops,
  bringTrip,
  copyLink,
  isLink,
  onceMore,
  readLink,
  suggestTrip,
} from './link';
import { readTrip } from './model';

const link = (data: object, version = 3) =>
  `https://tupa.one/i#${version}.${deflateRawSync(JSON.stringify(data)).toString('base64url')}`;

const kyoto = {
  type: 'trip',
  trip: {
    title: 'Kyoto in spring',
    destination: 'Kyoto, Japan',
    start: '2027-04-02',
    end: '2027-04-05',
    tz: 'Asia/Tokyo',
    currency: 'jpy',
    travelers: [{ name: 'Zoe' }, { name: 'Ken' }],
    days: [
      {
        date: '2027-04-02',
        items: [
          {
            kind: 'flight',
            title: 'UA 837',
            start: '2027-04-01T11:00',
            startTz: 'America/Los_Angeles',
            end: '2027-04-02T15:10',
            endTz: 'Asia/Tokyo',
            from: { code: 'SFO' },
            to: { code: 'NRT' },
            number: 'UA 837',
            confirmation: 'K7',
            price: { amount: 820.5, currency: 'usd' },
          },
          { kind: 'lodging', title: 'Ryokan', start: '2027-04-02', end: '2027-04-05', room: '12' },
        ],
      },
      {
        date: '2027-04-03',
        items: [
          { kind: 'restaurant', title: 'Dinner', timeOfDay: 'evening', durationMinutes: 90 },
          { kind: 'transport', title: 'Shinkansen to Osaka', start: '23:30', end: '00:40' },
          { kind: 'activity', title: 'Bad facts', start: '25:99', url: 'javascript:alert(1)' },
        ],
      },
    ],
    ideas: [{ kind: 'activity', title: 'Zoo', notes: 'With Ken' }],
  },
};

it('brings a trip with everything in it', async () => {
  const store = memoryStore();
  const content = await readLink(link(kyoto));
  if (content.type !== 'trip') throw Error('not a trip');
  const { id } = await bringTrip(store, content, { name: 'Me', known: 'Zoe' });
  const trip = readTrip(store.getSnapshot().records, id)!;
  expect(trip.title).toBe('Kyoto in spring');
  expect(trip.details).toMatchObject({ startDay: '2027-04-02', currency: 'JPY' });
  expect(trip.people.map(({ payload }) => payload.name)).toEqual(['Me', 'Ken']);
  expect(trip.ideas.map(({ payload }) => payload.name)).toEqual(['Zoo']);
  const stops = trip.days.flatMap(({ stops }) => stops.map(({ record }) => record.payload));
  const find = (title: string) => stops.find((one) => one.title === title)!;
  expect(find('UA 837')).toMatchObject({
    start: '2027-04-01T18:00:00.000Z',
    end: '2027-04-02T06:10:00.000Z',
    itineraryV1: {
      kind: 'flight',
      place: 'SFO → NRT',
      status: 'booked',
      endTimeZone: 'Asia/Tokyo',
      price: { minor: 82050, currency: 'USD' },
    },
  });
  expect(find('Ryokan')).toMatchObject({
    start: '2027-04-02T06:00:00.000Z',
    end: '2027-04-05T02:00:00.000Z',
    itineraryV1: { kind: 'stay', room: '12' },
  });
  expect(find('Dinner')).toMatchObject({
    start: '2027-04-03T10:00:00.000Z',
    end: '2027-04-03T11:30:00.000Z',
  });
  expect(find('Shinkansen to Osaka')).toMatchObject({
    end: '2027-04-03T15:40:00.000Z',
    itineraryV1: { kind: 'train' },
  });
  expect(find('Bad facts').anytime).toBe(true);
  expect(find('Bad facts').itineraryV1.link).toBeUndefined();
});

it('adds plans and expenses once', async () => {
  const store = memoryStore();
  const content = await readLink(link(kyoto));
  if (content.type !== 'trip') throw Error('not a trip');
  const { id } = await bringTrip(store, content, { name: 'Me', known: 'Zoe' });
  const trip = () => readTrip(store.getSnapshot().records, id)!;

  // The first version called them bookings.
  const more = await readLink(
    link(
      {
        type: 'bookings',
        bookings: [{ kind: 'activity', title: 'Temple', start: '2027-04-04T10:00' }],
      },
      1,
    ),
  );
  if (more.type !== 'add') throw Error('not plans');
  expect(await addStops(store, trip(), more.stops)).toBe(1);
  expect(await addStops(store, trip(), more.stops)).toBe(0);

  const spent = await readLink(
    link({
      type: 'expenses',
      trip: { title: 'kyoto in SPRING' },
      expenses: [
        { title: 'Lunch', amount: 3001, currency: 'JPY', date: '2027-04-03' },
        {
          title: 'Taxi',
          amount: 10.01,
          currency: 'USD',
          date: '2027-04-03',
          paidBy: 'Zoe',
          split: [{ name: 'Ken', share: 2 }, { name: 'Ada' }],
        },
      ],
    }),
  );
  if (spent.type !== 'expenses') throw Error('not expenses');
  expect(suggestTrip([{ title: 'Other', details: {} }, trip()], spent.hint)?.title).toBe(
    trip().title,
  );
  expect(await addExpenses(store, trip(), spent.expenses, 'Zoe')).toBe(2);
  expect(await addExpenses(store, trip(), spent.expenses, 'Zoe')).toBe(0);
  const [me, ken, ada] = trip().people;
  expect(ada!.payload.name).toBe('Ada');
  const [lunch, taxi] = trip().purchases.map(({ payload }) => payload.purchase);
  expect(lunch!.payer).toBe(me!.id);
  expect(lunch!.shares.map(({ minor }) => minor).sort((a, b) => a - b)).toEqual([1000, 1000, 1001]);
  expect(taxi).toMatchObject({ payer: me!.id, totalMinor: 1001 });
  expect(taxi!.shares.find(({ participant }) => participant === ken!.id)?.minor).toBe(667);
});

it('says what is wrong with a link', async () => {
  expect(isLink(link(kyoto))).toBe(true);
  expect(isLink('Dinner at 7.30')).toBe(false);
  await expect(readLink('https://tupa.one/i#9.abcdefghij')).rejects.toMatchObject({
    problem: 'newer',
  });
  await expect(readLink('#3.abcdefghij')).rejects.toMatchObject({ problem: 'damaged' });
  await expect(readLink(link({ type: 'trip', trip: {} }))).rejects.toMatchObject({
    problem: 'damaged',
  });
  const bomb = link({ type: 'trip', trip: { title: 'a'.repeat(1_100_000) } });
  await expect(readLink(bomb)).rejects.toMatchObject({ problem: 'large' });
});

it('gives someone else a copy without costs, people and codes', async () => {
  const store = memoryStore();
  const content = await readLink(link(kyoto));
  if (content.type !== 'trip') throw Error('not a trip');
  const { id } = await bringTrip(store, content, { name: 'Me', known: 'Zoe' });
  const url = await copyLink(readTrip(store.getSnapshot().records, id)!);
  expect(isLink(url)).toBe(true);
  const copy = await readLink(url);
  if (copy.type !== 'trip') throw Error('not a trip');
  expect(copy).toMatchObject({ title: content.title, start: content.start, end: content.end });
  expect(copy.people).toEqual([]);
  expect(copy.destinations).toEqual(readTrip(store.getSnapshot().records, id)!.destinations);
  const facts = (stops: typeof content.stops) =>
    stops
      .map(({ title, kind, day, time, endTime, place, details }) =>
        [title, kind, day, time, endTime, place, details?.timeZone].join('|'),
      )
      .sort();
  expect(facts(copy.stops)).toEqual(facts(content.stops));
  const flight = copy.stops.find(({ title }) => title === 'UA 837')!;
  expect(flight.details).toMatchObject({ number: 'UA 837', confirmation: undefined });
  expect(flight.details?.price).toBeUndefined();
});

it('begins another trip with the plans of one that is over', async () => {
  const store = memoryStore();
  const content = await readLink(link(kyoto));
  if (content.type !== 'trip') throw Error('not a trip');
  const { id, zoneId } = await bringTrip(store, content, { name: 'Me' });
  await addTask(store, zoneId, 'Buy a rail pass');
  const old = readTrip(store.getSnapshot().records, id)!;
  // From Friday to Monday, as before.
  const dates = nextTime(old.details, '2028-05-01');
  expect(dates).toEqual({ startDay: '2029-03-30', endDay: '2029-04-02' });
  const again = async (dates: { startDay?: string; endDay?: string }) => {
    const made = await createTrip(store, {
      title: 'Again',
      scene: 'arch',
      people: [],
      details: dates,
    });
    await store.write(made.zoneId, onceMore(old, dates));
    const trip = readTrip(store.getSnapshot().records, made.id)!;
    return { trip, stops: trip.days.flatMap(({ stops }) => stops) };
  };
  // One day less than before.
  const { trip, stops } = await again({ ...dates, endDay: '2029-04-01' });
  const find = (title: string) => stops.find(({ record }) => record.payload.title === title);
  // It still leaves the evening before, without its number and its code.
  expect(find('UA 837')?.day).toBe('2029-03-29');
  expect(find('UA 837')?.record.payload.itineraryV1).not.toHaveProperty('number');
  expect(find('UA 837')?.record.payload.itineraryV1).not.toHaveProperty('confirmation');
  // Nobody stays longer than the trip.
  expect(find('Ryokan')?.record.payload.end).toBe('2029-04-01T02:00:00.000Z');
  expect(trip.tasks.map(({ payload }) => payload.title)).toEqual(['Buy a rail pass']);
  expect(trip.purchases).toEqual([]);
  // Without dates everything waits as an idea.
  const undated = await again({});
  expect(undated.stops).toEqual([]);
  expect(undated.trip.ideas).toHaveLength(stops.length + old.ideas.length);
});

it('keeps every place of a trip in a copy', async () => {
  const store = memoryStore();
  const places = [
    { name: 'Kyoto', detail: 'Japan', country: 'JP', latitude: 35.01, longitude: 135.77 },
    { name: 'Nara', timeZone: 'Asia/Tokyo', currency: 'JPY' },
  ];
  const wrong = [{ name: '' }, { name: 'Uji', country: 'Japan', latitude: 95, longitude: 0 }];
  const data = { type: 'trip', trip: { ...kyoto.trip, destinations: [...places, ...wrong] } };
  const content = await readLink(link(data));
  if (content.type !== 'trip') throw Error('not a trip');
  const { id } = await bringTrip(store, content, { name: 'Me' });
  const trip = readTrip(store.getSnapshot().records, id)!;
  expect(trip.destinations).toEqual([...places, { name: 'Uji' }]);
  expect(await readLink(await copyLink(trip))).toMatchObject({ destinations: trip.destinations });
});
