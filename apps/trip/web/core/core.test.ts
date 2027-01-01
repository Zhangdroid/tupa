import { describe, expect, it } from 'vite-plus/test';
import { weightedShares } from '@tupa/app-web/money';
import {
  equalShares,
  weightedShares as referenceShares,
  type Purchase,
} from '@tupa/schemas/finance';
import { memoryStore } from '@tupa/app-web/records';
import { uuid7 } from '@tupa/sdk/uuid';
import type { WorldPhoto } from '@tupa/schemas/world';
import {
  addTask,
  createTrip,
  savePurchase,
  datesNote,
  removeTrip,
  saveStop,
  settle,
  stopInput,
  updateTrip,
} from './actions';
import {
  itemsIn,
  expenseOf,
  faceOf,
  openingDay,
  plannedOf,
  readTrip,
  readTrips,
  type Stop,
  openNights,
  otherStay,
  usualNights,
} from './model';
import { find } from './find';
import { scheduleGap } from '@tupa/app-web/time';
import { cameFrom, freeEvening, ideasFor, onFoot, pauses } from './pauses';
import { guessPlace, isZone } from './places';
import {
  amountText,
  exampleAmount,
  isUneven,
  parseAmount,
  parseShare,
  repaid,
  shareIn,
  splitShares,
  standing,
  totalIn,
  transfers,
  transfersIn,
  formatMoney,
} from './money';
import { toCalendar } from './calendar';
import { addPapers, papersOf } from './papers';
import { addSamples, hasSamples, removeSamples } from './samples';
import { localClock, movedEnd, toInstant } from './time';

const now = new Date('2027-04-06T00:00:00Z');

async function kyoto() {
  const store = memoryStore();
  const { id } = await createTrip(store, {
    title: 'Kyoto',
    scene: 'tower',
    people: ['Lin', 'Mia'],
    details: { startDay: '2027-04-05', endDay: '2027-04-07', timeZone: 'Asia/Tokyo' },
  });
  return { store, read: () => readTrip(store.getSnapshot().records, id, now)! };
}
const lunch = { title: 'Lunch', kind: 'meal', day: '2027-04-06', time: '12:30' } as const;

describe('a calendar', () => {
  it('has every plan with its time, and names each so that it can change', async () => {
    const { store, read } = await kyoto();
    const { plan } = await saveStop(store, read(), {
      ...lunch,
      endTime: '13:30',
      place: 'Nishiki, stall 4',
      details: { confirmation: 'KX-2201', status: 'maybe' },
      notes:
        'No shoes; cash only\nAsk for the garden, which is behind the second door on the left side',
    });
    await saveStop(store, read(), {
      title: 'Gifts',
      kind: 'activity',
      day: '2027-04-07',
      time: undefined,
    });
    const words = { number: 'Number', confirmation: 'Booking', seat: 'Seat', room: 'Room' };
    const text = toCalendar(read(), words);
    const lines = text.replaceAll('\r\n ', '').split('\r\n');
    expect(lines).toContain(`UID:${plan}@tupa`);
    expect(lines).toContain('DTSTART:20270406T033000Z');
    expect(lines).toContain('DTEND:20270406T043000Z');
    expect(lines).toContain('LOCATION:Nishiki\\, stall 4');
    expect(lines).toContain('STATUS:TENTATIVE');
    expect(lines.find((line) => line.startsWith('DESCRIPTION:'))).toBe(
      'DESCRIPTION:No shoes\\; cash only\\nAsk for the garden\\, which is behind the second door on the left side\\nBooking: KX-2201',
    );
    expect(lines).toContain('DTSTART;VALUE=DATE:20270407');
    expect(lines).toContain('DTEND;VALUE=DATE:20270408');
    for (const line of text.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

describe('find', () => {
  it('looks through plans, ideas, money and the list, also in notes and numbers', async () => {
    const { store, read } = await kyoto();
    await saveStop(store, read(), {
      ...lunch,
      title: 'Café Bibliotic',
      details: { confirmation: 'KX-2201' },
      notes: 'Ask for the garden\nNo shoes',
    });
    await saveStop(store, read(), {
      title: 'Garden walk',
      kind: 'activity',
      day: undefined,
      time: undefined,
    });
    await addTask(store, read().zoneId, 'Buy garden shears');
    const found = (text: string) => find(read(), text).map(({ kind, why }) => [kind, why]);
    expect(found('cafe')).toEqual([['plan', undefined]]);
    expect(found('kx-22')).toEqual([['plan', 'KX-2201']]);
    // Nobody at a counter thinks of the hyphen.
    expect(found('kx2201')).toEqual([['plan', 'KX-2201']]);
    expect(found('Garden')).toEqual([
      ['plan', 'Ask for the garden'],
      ['idea', undefined],
      ['task', undefined],
    ]);
    // The word for a kind finds all of that kind, and 确认号 whatever has a number.
    expect(found('餐厅')).toEqual([['plan', undefined]]);
    expect(found('Restaurants')).toEqual([['plan', undefined]]);
    expect(found('确认号')).toEqual([['plan', 'KX-2201']]);
    expect(found('hotel')).toEqual([]);
    // Every word counts, in any order.
    expect(found('shoes cafe')).toEqual([['plan', 'No shoes']]);
    expect(found('cafe tokyo')).toEqual([]);
    expect(found(' ')).toEqual([]);
  });
});

describe('time', () => {
  it('keeps the wall clock in the destination', () => {
    expect(toInstant('2027-04-06', '09:00', 'Asia/Tokyo')).toBe('2027-04-06T00:00:00.000Z');
  });
  it('moves a time skipped by daylight saving forward and picks the earlier repeated one', () => {
    const skipped = toInstant('2027-03-14', '02:30', 'America/New_York');
    expect(localClock(skipped, 'America/New_York')).toBe('03:00');
    expect(toInstant('2027-11-07', '01:30', 'America/New_York')).toBe('2027-11-07T05:30:00.000Z');
  });
  it('keeps how long a plan lasts when it starts at another time', () => {
    expect(movedEnd('19:30', '21:00', '20:15')).toBe('21:45');
    expect(movedEnd('22:00', '00:30', '19:00')).toBe('21:30');
    expect(movedEnd('19:30', '21:00', '23:00')).toBe('00:30');
    expect(movedEnd('19:30', '', '20:00')).toBe('');
    expect(movedEnd('', '21:00', '20:00')).toBe('21:00');
  });
});

describe('free time', () => {
  const plan = async (
    ...plans: [kind: 'meal' | 'activity' | 'flight' | 'stay', string, string?][]
  ) => {
    const { store, read } = await kyoto();
    for (const [kind, time, endTime] of plans)
      await saveStop(store, read(), { title: time, kind, day: lunch.day, time, endTime });
    return { store, read, stops: read().days[1]!.stops };
  };
  const free = async (...plans: Parameters<typeof plan>) =>
    pauses((await plan(...plans)).stops).map(
      (pause) => pause && [pause.free, pause.clash?.record.payload.title],
    );
  it('counts from the end of all plans before', async () => {
    expect(
      await free(['activity', '09:00', '15:00'], ['meal', '12:00', '13:00'], ['meal', '18:00']),
    ).toEqual([undefined, [-180, '09:00'], [180, undefined]]);
  });
  it('leaves time for the airport, and lets someone check in during a plan', async () => {
    expect(await free(['meal', '09:00', '10:00'], ['flight', '15:00'])).toEqual([
      undefined,
      [180, undefined],
    ]);
    expect(await free(['activity', '14:00', '16:00'], ['stay', '15:00'])).toEqual([
      undefined,
      [-60, undefined],
    ]);
  });
  it('keeps short overlaps distinct from the airport buffer', () => {
    expect(scheduleGap(-1, false, false)).toEqual({ free: -1, clash: true });
    expect(scheduleGap(59_999, false, false)).toEqual({ free: 0, clash: false });
    expect(scheduleGap(60_000, true, false)).toEqual({ free: -119, clash: false });
  });
  it('knows a free evening', async () => {
    const evening = async (clock: string, ...plans: Parameters<typeof plan>) =>
      freeEvening(
        (await plan(...plans)).stops,
        lunch.day,
        'Asia/Tokyo',
        Date.parse(toInstant(lunch.day, clock, 'Asia/Tokyo')),
      );
    expect(await evening('09:00', ['meal', '12:30', '14:00'])).toBe('18:00');
    expect(await evening('18:40', ['meal', '12:30', '14:00'])).toBe('19:00');
    expect(await evening('20:10', ['meal', '12:30', '14:00'])).toBeUndefined();
    expect(await evening('09:00', ['meal', '18:30'])).toBeUndefined();
    expect(await evening('09:00', ['meal', '16:15'])).toBe('18:30');
    expect(await evening('09:00', ['meal', '16:15', '18:15'])).toBe('18:30');
    expect(await evening('09:00', ['meal', '16:15', '18:31'])).toBeUndefined();
    const trip = await plan(['meal', '09:00', '10:00']);
    const kathmandu = 'Asia/Kathmandu';
    const now = Date.parse(toInstant(lunch.day, '18:05', kathmandu));
    expect(freeEvening(trip.stops, lunch.day, kathmandu, now)).toBe('18:30');
    expect(freeEvening(trip.stops, lunch.day, kathmandu, now + 86_400_000)).toBeUndefined();
    expect(await evening('09:00', ['flight', '12:30', '14:00'])).toBeUndefined();
    expect(await evening('09:00')).toBeUndefined();
  });
  it('knows where someone comes from, and how far that is on foot', async () => {
    const { read, stops } = await plan(
      ['meal', '09:00'],
      ['activity', '11:00'],
      ['flight', '15:00'],
      ['meal', '20:00'],
    );
    const [first, second, , last] = stops as [Stop, Stop, Stop, Stop];
    expect(cameFrom(read(), second)?.record.id).toBe(first.record.id);
    expect([cameFrom(read(), first), cameFrom(read(), last)]).toEqual([undefined, undefined]);
    expect([0.05, 0.5, 2, 5].map(onFoot)).toEqual([0, 10, 35, undefined]);
  });
  it('offers the ideas nearby first', async () => {
    const { store, read } = await plan();
    const at = (latitude: number) => ({ details: { latitude, longitude: 135.7 } });
    await saveStop(store, read(), { ...lunch, ...at(35) });
    for (const [title, details] of [
      ['Somewhere', {}],
      ['Far', at(36)],
      ['Near', at(35.1)],
    ] as const)
      await saveStop(store, read(), {
        title,
        kind: 'activity',
        day: undefined,
        time: undefined,
        ...details,
      });
    const names = (day?: string, time?: string) =>
      ideasFor(read(), day, time).map(({ payload }) => payload.name);
    expect(names(lunch.day, '14:00')).toEqual(['Near', 'Far', 'Somewhere']);
    // Nobody asked to fill a day that has plans. An empty one waits for some.
    expect([names(lunch.day), names(), names('2027-04-07').length]).toEqual([[], [], 3]);
  });
});

describe('a split', () => {
  const minors = (...given: Parameters<typeof splitShares>) => {
    const { shares, left } = splitShares(...given);
    return [Object.fromEntries(shares.map((one) => [one.participant, one.minor])), left];
  };
  const [a, b, c] = [uuid7(), uuid7(), uuid7()].sort() as [string, string, string];
  it('breaks exact remainder ties by participant across the entire safe integer range', () => {
    const inputs = [
      { participant: c, weight: 10 },
      { participant: b, weight: 3 },
      { participant: a, weight: 1 },
    ];
    expect(weightedShares(2, inputs).map((row) => row.minor)).toEqual([0, 1, 1]);
    for (const total of [2, 101, Number.MAX_SAFE_INTEGER]) {
      for (const multiplier of [1, 1e12]) {
        const rows = inputs.map((row) => ({ ...row, weight: row.weight * multiplier }));
        expect(weightedShares(total, rows)).toEqual(referenceShares(total, rows));
      }
    }
  });
  it('keeps empty drafts and divides the largest safe total by stable ID', () => {
    expect(minors(42, [])).toEqual([{}, 42]);
    expect(isUneven([])).toBe(false);
    expect(minors(1000, [c, b, a], { [b]: 201 })).toEqual([{ [a]: 400, [b]: 201, [c]: 399 }, 0]);
    expect(splitShares(Number.MAX_SAFE_INTEGER, [b, c, a]).shares).toEqual(
      equalShares(Number.MAX_SAFE_INTEGER, [c, a, b]),
    );
    expect(() => splitShares(100, [a, a])).toThrow('duplicate_participant');
  });
  it('gives the rest to those without an amount of their own', () => {
    expect(minors(1000, [a, b, c])).toEqual([{ [a]: 334, [b]: 333, [c]: 333 }, 0]);
    expect(minors(1000, [a, b, c], { [b]: 500 })).toEqual([{ [a]: 250, [b]: 500, [c]: 250 }, 0]);
    expect(minors(1000, [a, b], { [b]: 1000 })).toEqual([{ [a]: 0, [b]: 1000 }, 0]);
    // Someone who does not share any more has no part in it.
    expect(minors(1000, [a, c], { [b]: 500 })).toEqual([{ [a]: 500, [c]: 500 }, 0]);
  });
  it('says what is missing or too much', () => {
    expect(minors(1000, [a, b], { [a]: 300, [b]: 500 })[1]).toBe(200);
    expect(minors(1000, [a, b], { [a]: 1200 })).toEqual([{ [a]: 1200, [b]: 0 }, -200]);
    expect(['', '0', '0.00', '12.5', 'x'].map((text) => parseShare(text, 'USD'))).toEqual([
      undefined,
      0,
      0,
      1250,
      undefined,
    ]);
  });
  it('reads each current expense once even when a page repeats or a bill cannot decode', async () => {
    const { store, read } = await kyoto();
    const { record, zoneId, people } = read();
    await savePurchase(store, zoneId, {
      title: 'Dinner',
      minor: 9000,
      currency: 'JPY',
      day: '2027-04-06',
      payer: people[0]!.id,
      sharedBy: people.map(({ id }) => id),
    });
    const { records } = store.getSnapshot();
    const bill = records.find(({ type }) => type === 'tupa.purchase')!;
    const damaged = { ...bill, id: uuid7(), payload: {} };
    const replay = readTrip([...records, damaged, bill], record.id, now)!;
    expect(replay.purchases).toEqual(read().purchases);
    const removed = {
      ...bill,
      updatedAt: '9999999999999' + bill.updatedAt.slice(13),
      deleted: true,
    };
    expect(readTrip([removed, ...records], record.id, now)!.purchases).toEqual([]);
  });

  it('is saved, and can become equal again', async () => {
    const { store, read } = await kyoto();
    const [lin, mia] = read().people.map(({ id }) => id) as [string, string];
    const input = { title: 'Dinner', minor: 9000, currency: 'JPY', day: '2027-04-06', payer: lin };
    const sharedBy = [lin, mia];
    await savePurchase(store, read().zoneId, { ...input, sharedBy, own: { [mia]: 2000 } });
    const saved = read().purchases[0]!;
    const { shares } = saved.payload.purchase;
    expect(shares.find((share) => share.participant === lin)?.minor).toBe(7000);
    expect(isUneven(shares)).toBe(true);
    await savePurchase(store, read().zoneId, { ...input, sharedBy }, saved);
    expect(isUneven(read().purchases[0]!.payload.purchase.shares)).toBe(false);
  });
});

describe('undo', () => {
  it('gives a plan back what it had, and takes away what was added', async () => {
    const { store, read } = await kyoto();
    const { undo: out } = await saveStop(store, read(), lunch);
    const stop = read().next!.record;
    const { undo } = await saveStop(
      store,
      read(),
      { ...lunch, title: 'Supper', time: '18:00', endTime: '19:00' },
      { stop },
    );
    expect(read().next?.record.payload).toMatchObject({ title: 'Supper' });
    await undo();
    expect(read().next?.record.payload).toEqual(stop.payload);
    await out();
    expect(read().next).toBeUndefined();
  });
  it('gives an idea back what it had', async () => {
    const { store, read } = await kyoto();
    const idea = { ...lunch, day: undefined, time: undefined };
    const { undo: out } = await saveStop(store, read(), idea);
    const before = read().ideas[0]!;
    const { undo } = await saveStop(store, read(), { ...idea, notes: 'Cash' }, { idea: before });
    expect(read().ideas[0]!.payload.notes).toBe('Cash');
    await undo();
    expect(read().ideas[0]!.payload).toEqual(before.payload);
    await out();
    expect(read().ideas).toEqual([]);
  });
  it('takes a to-do from the list', async () => {
    const { store, read } = await kyoto();
    const undo = await addTask(store, read().zoneId, 'Adapter');
    expect(read().tasks).toHaveLength(1);
    await undo();
    expect(read().tasks).toEqual([]);
  });
});

describe('plans', () => {
  it('lists every day of the trip and opens on today', async () => {
    const { store, read } = await kyoto();
    await saveStop(store, read(), lunch);
    expect(read().days.map(({ day, stops }) => [day, stops.length])).toEqual([
      ['2027-04-05', 0],
      ['2027-04-06', 1],
      ['2027-04-07', 0],
    ]);
    expect(openingDay(read(), now)).toBe('2027-04-06');
    expect(read().phase).toEqual({ kind: 'now', day: 2, of: 3 });
    expect(read().next?.record.payload.title).toBe('Lunch');
  });

  it('keeps every night of a stay that a sentence named', async () => {
    const { store, read } = await kyoto();
    const draft = { title: 'Inn', kind: 'stay', nights: 2 } as const;
    const { plan: id } = await saveStop(store, read(), stopInput(draft, '2027-04-05'));
    const [stay] = read().days[0]!.stops;
    expect(stay!.record.id).toBe(id);
    expect(stay!.endDay).toBe('2027-04-07');
    expect(localClock(stay!.record.payload.start, 'Asia/Tokyo')).toBe('15:00');
    expect(stopInput(draft, undefined)).toMatchObject({ time: undefined, endDay: undefined });
  });

  it('turns an idea into a plan and back without keeping a copy', async () => {
    const { store, read } = await kyoto();
    await saveStop(store, read(), { ...lunch, day: undefined, notes: 'Cash only' });
    const [idea] = read().ideas;
    await saveStop(store, read(), { ...lunch, notes: idea!.payload.notes }, { idea: idea! });
    expect(read().ideas).toHaveLength(0);
    const stop = read().days[1]!.stops[0]!.record;
    expect(stop.payload.itineraryV1.notes).toBe('Cash only');
    await saveStop(store, read(), { ...lunch, day: undefined }, { stop });
    expect(read().days[1]!.stops).toHaveLength(0);
    expect(read().ideas).toHaveLength(1);
  });

  it('keeps its tickets when a plan becomes an idea and back, and undo returns them', async () => {
    const { store, read } = await kyoto();
    const { plan } = await saveStop(store, read(), lunch);
    const file = new Blob(['%PDF-'], { type: 'application/pdf' });
    await addPapers(store, read().zoneId, plan!, [{ name: 'Table for two.pdf', file }]);
    const titles = (id: string) => papersOf(read(), id).map(({ payload }) => payload.title);
    expect(titles(plan!)).toEqual(['Table for two']);
    expect(find(read(), 'two').map(({ kind, why }) => [kind, why])).toEqual([
      ['plan', 'Table for two'],
    ]);
    const stop = read().days[1]!.stops[0]!.record;
    const { idea, undo } = await saveStop(store, read(), { ...lunch, day: undefined }, { stop });
    expect(titles(plan!)).toEqual([]);
    expect(titles(idea!)).toEqual(['Table for two']);
    await undo();
    expect(titles(plan!)).toEqual(['Table for two']);
    const back = await removeTrip(store, read());
    await back();
    expect(titles(plan!)).toEqual(['Table for two']);
  });

  it('keeps where something is while it is an idea', async () => {
    const { store, read } = await kyoto();
    const details = { latitude: 35.005, longitude: 135.7649, address: 'Nishikikoji-dori' };
    await saveStop(store, read(), { ...lunch, place: '', details, day: undefined });
    const [idea] = read().ideas;
    expect(idea!.payload.location).toEqual({ lat: 35.005, lng: 135.7649 });
    await saveStop(store, read(), { ...lunch, place: '' }, { idea: idea! });
    expect(read().days[1]!.stops[0]!.record.payload.itineraryV1).toMatchObject(details);
  });

  it('puts plans without a time last and drops the old end time', async () => {
    const { store, read } = await kyoto();
    await saveStop(store, read(), { ...lunch, endTime: '13:30' });
    await saveStop(store, read(), { ...lunch, title: 'Dinner', time: '19:00' });
    const [first] = read().days[1]!.stops;
    await saveStop(store, read(), { ...lunch, time: undefined }, { stop: first!.record });
    const stops = read().days[1]!.stops.map((s) => s.record.payload);
    expect(stops.map((s) => s.title)).toEqual(['Dinner', 'Lunch']);
    expect(stops[1]).toMatchObject({ anytime: true });
    expect(stops[1]!.end).toBeUndefined();
  });

  it('ends after midnight on the next day', async () => {
    const { store, read } = await kyoto();
    await saveStop(store, read(), { ...lunch, time: '22:00', endTime: '00:30' });
    expect(read().days[1]!.stops[0]!.endDay).toBe('2027-04-07');
  });

  it('keeps a booking while its day is open, and gives everything back', async () => {
    const { store, read } = await kyoto();
    const details = {
      confirmation: 'KX-88',
      link: 'https://example.com/b',
      seat: '12A',
      price: { minor: 4200, currency: 'JPY' },
    };
    const booked = { ...lunch, endTime: '13:30', place: 'Giro Giro', notes: 'Window', details };
    await saveStop(store, read(), booked);
    const stop = read().days[1]!.stops[0]!.record;
    await saveStop(store, read(), { ...booked, day: undefined }, { stop });
    const [idea] = read().ideas;
    // Other apps read these words.
    expect(idea!.payload.notes).toBe('Giro Giro\nWindow');
    expect(plannedOf(idea!)).toMatchObject({ ...details, place: 'Giro Giro', time: '12:30' });

    // The list of ideas knows only the name and the notes.
    const { name: title, notes } = idea!.payload;
    const onDay = { title, kind: 'meal', day: '2027-04-07', time: undefined, notes } as const;
    await saveStop(store, read(), onDay, { idea: idea! });
    const { payload } = read().days[2]!.stops[0]!.record;
    expect(payload.itineraryV1).toMatchObject({ ...details, place: 'Giro Giro', notes: 'Window' });
    expect(localClock(payload.start, 'Asia/Tokyo')).toBe('12:30');
    expect(localClock(payload.end!, 'Asia/Tokyo')).toBe('13:30');
  });

  it('forgets what someone emptied in the form of an idea', async () => {
    const { store, read } = await kyoto();
    const input = { ...lunch, day: undefined, time: undefined };
    await saveStop(store, read(), { ...input, details: { confirmation: 'KX-88' } });
    const [idea] = read().ideas;
    await saveStop(store, read(), { ...input, details: { confirmation: '' } }, { idea: idea! });
    expect(plannedOf(read().ideas[0]!)).toBeUndefined();
  });

  it('believes newer notes of another app over the ones it kept', async () => {
    const { store, read } = await kyoto();
    const details = { confirmation: 'KX-88' };
    await saveStop(store, read(), { ...lunch, day: undefined, notes: 'Window', details });
    const [idea] = read().ideas;
    await store.write(read().zoneId, [
      { kind: 'update', id: idea!.id, patch: { notes: 'Terrace' } },
    ]);
    expect(plannedOf(read().ideas[0]!)).toMatchObject({ ...details, notes: 'Terrace' });
  });

  it('keeps plans on their days when only one end of the trip moves', async () => {
    const { store, read } = await kyoto();
    await saveStop(store, read(), lunch);
    const input = { title: 'Kyoto', scene: 'tower' };
    const dates = (startDay: string, endDay: string) => ({
      ...input,
      details: { startDay, endDay },
    });
    await updateTrip(store, read(), dates('2027-04-04', '2027-04-07'));
    expect(read().next?.day).toBe('2027-04-06');
    // Longer at both ends is no move either.
    await updateTrip(store, read(), dates('2027-04-03', '2027-04-08'));
    expect(read().next?.day).toBe('2027-04-06');
    // A trip that moves may also get longer.
    const undo = await updateTrip(store, read(), dates('2027-04-10', '2027-04-16'));
    expect(read().next?.day).toBe('2027-04-13');
    await undo!();
    expect(read().next?.day).toBe('2027-04-06');
    expect(read().details).toMatchObject({ startDay: '2027-04-03', endDay: '2027-04-08' });
    // Without a change of the dates there is nothing to take back.
    expect(await updateTrip(store, read(), { ...input, details: {} })).toBeUndefined();
  });

  it('says what new dates do to the plans', async () => {
    const { store, read } = await kyoto();
    const note = (startDay: string, endDay: string) => datesNote(read(), { startDay, endDay });
    expect(note('2027-04-06', '2027-04-08')).toBeUndefined();
    await saveStop(store, read(), lunch);
    for (const [index, title] of ['A', 'B', 'C', 'D'].entries())
      await saveStop(store, read(), {
        title,
        kind: 'train',
        day: '2027-04-07',
        time: `08:0${index}`,
        details: { status: 'booked' },
      });
    expect(note('2027-04-05', '2027-04-07')).toBeUndefined();
    expect(note('2027-04-07', '2027-04-09')).toEqual({
      moves: true,
      rebook: 'A, B, C +1',
      leftOut: '',
    });
    expect(note('2027-04-05', '2027-04-06')).toMatchObject({ moves: false, leftOut: 'A, B, C +1' });
    expect(note('2027-04-06', '2027-04-07')).toMatchObject({ moves: false, rebook: '' });
  });

  it('knows how long someone stays who does not say it', async () => {
    const { store, read } = await kyoto();
    expect(usualNights(read(), '2027-04-05')).toBe(2);
    expect(usualNights(read(), '2027-04-07')).toBe(1);
    const inn = { title: 'Inn', kind: 'stay', day: '2027-04-06', time: '15:00' } as const;
    await saveStop(store, read(), { ...inn, endDay: '2027-04-07', endTime: '11:00' });
    expect(usualNights(read(), '2027-04-05')).toBe(1);
    expect(usualNights(read(), '2027-04-06')).toBe(1);
  });

  it('counts the nights without a place to stay', async () => {
    const { store, read } = await kyoto();
    expect(openNights(read())).toEqual([]);
    const inn = { title: 'Inn', kind: 'stay', day: '2027-04-06', time: '15:00' } as const;
    await saveStop(store, read(), { ...inn, endDay: '2027-04-07', endTime: '11:00' });
    expect(openNights(read())).toEqual(['2027-04-05']);
    // Another hotel for the same night is worth a word, one for the night before is not.
    const other = otherStay(read(), '2027-04-05', 2);
    expect(other?.record.payload.title).toBe('Inn');
    expect(otherStay(read(), '2027-04-05', 1)).toBeUndefined();
    expect(otherStay(read(), '2027-04-06', 1, other?.record.id)).toBeUndefined();
    const bus = {
      title: 'Night bus',
      kind: 'transport',
      day: '2027-04-05',
      time: '22:00',
    } as const;
    await saveStop(store, read(), { ...bus, endDay: '2027-04-06', endTime: '07:00' });
    expect(openNights(read())).toEqual([]);
  });

  it('finds the expense that a plan already has', async () => {
    const { store, read } = await kyoto();
    const price = { minor: 4200, currency: 'JPY' };
    await saveStop(store, read(), { ...lunch, details: { price } });
    const stop = () => read().days[1]!.stops[0]!;
    expect(expenseOf(read(), stop())).toBeUndefined();
    const [payer] = read().people.map(({ id }) => id);
    const cost = { ...price, day: '2027-04-06', payer: payer!, sharedBy: [payer!] };
    await savePurchase(store, read().zoneId, { ...cost, title: 'Lunch', minor: 900 });
    expect(expenseOf(read(), stop())).toBeUndefined();
    await savePurchase(store, read().zoneId, { ...cost, title: ' lunch' });
    expect(expenseOf(read(), stop())?.payload.purchase.totalMinor).toBe(4200);
  });

  it('moves plans with the trip', async () => {
    const { store, read } = await kyoto();
    await saveStop(store, read(), lunch);
    await updateTrip(store, read(), {
      title: 'Kyoto',
      scene: 'tower',
      details: { startDay: '2027-05-05', endDay: '2027-05-07' },
    });
    const [, second] = read().days;
    expect(second).toMatchObject({ day: '2027-05-06' });
    expect(localClock(second!.stops[0]!.record.payload.start, 'Asia/Tokyo')).toBe('12:30');
  });
});

it('remembers that someone chose the drawing over a photo', async () => {
  const { store, read } = await kyoto();
  const photo: WorldPhoto = {
    id: 'a',
    url: 'https://example.com/a.jpg',
    width: 3,
    height: 2,
    color: '#336699',
    author: 'Ana',
    authorUrl: 'https://example.com/ana',
    source: 'Example',
    sourceUrl: 'https://example.com',
  };
  const save = (chosen: WorldPhoto | null | undefined) =>
    updateTrip(store, read(), {
      title: 'Kyoto',
      scene: 'tower',
      photo: chosen,
      details: read().details,
    });
  await save(undefined);
  expect(read().record.payload.drawn).toBeUndefined();
  await save(null);
  expect(read().record.payload).toMatchObject({ drawn: true });
  await save(photo);
  expect(read().record.payload.photo).toEqual(photo);
  expect(read().record.payload.drawn).toBeUndefined();
  await save(null);
  expect(read().record.payload.photo).toBeUndefined();
  expect(read().record.payload.drawn).toBe(true);
});

describe('money', () => {
  it('reads amounts the way people type them', () => {
    expect(parseAmount('1,280.5', 'EUR')).toBe(128050);
    expect(parseAmount('12,50', 'EUR')).toBe(1250);
    expect(parseAmount('1.280', 'EUR')).toBe(128000);
    expect(parseAmount('12,800', 'JPY')).toBe(12800);
    for (const bad of ['', '0', '-5', '1.2.3', '12.345,6x', 'ten']) {
      expect(parseAmount(bad, 'EUR')).toBeUndefined();
    }
    expect(parseAmount('9.5', 'JPY')).toBeUndefined();
    expect(parseAmount('1,234,567.89', 'USD')).toBe(123456789);
    expect(parseAmount('1’280,5', 'EUR')).toBe(128050);
    expect(parseAmount('0.009', 'KWD')).toBe(9);
    expect(parseAmount('90071992547409.91', 'USD')).toBe(9007199254740991);
    expect(parseAmount('90071992547409.92', 'USD')).toBeUndefined();
    expect(parseAmount('1234,567', 'EUR')).toBeUndefined();
    expect(parseAmount('1.2.3', 'EUR')).toBeUndefined();
    expect(amountText(5, 'EUR')).toBe('0.05');
    expect([undefined, 1.1, 0.9, 0.0064, 0.0007].map((rate) => exampleAmount(rate))).toEqual([
      '1',
      '1',
      '1',
      '100',
      '1000',
    ]);
  });

  it('cancels debts in both directions and settles to zero', async () => {
    const { store, read } = await kyoto();
    const [lin, mia] = read().people.map((p) => p.id) as [string, string];
    const bill = (payer: string, totalMinor: number) => ({
      id: uuid7(),
      purchase: {
        day: '2027-04-06',
        currency: 'JPY',
        totalMinor,
        payer,
        shares: equalShares(totalMinor, [lin, mia]),
      } satisfies Purchase,
    });
    const bills = [bill(lin, 6000), bill(mia, 2000)];
    const [transfer, ...rest] = transfers(bills, []);
    expect(rest).toEqual([]);
    expect(transfer).toMatchObject({ from: mia, to: lin, minor: 2000 });
    expect(transfer!.repayments).toHaveLength(2);
    await settle(store, read().zoneId, transfer!, '2027-04-07');
    const paid = read().repayments.map((r) => r.payload.repayment);
    expect(transfers(bills, paid)).toEqual([]);
    // Two payments cancel out, so the page shows the one that people remember.
    expect(repaid(read().repayments)).toMatchObject([
      { from: mia, to: lin, minor: 2000, day: '2027-04-07', records: [{}, {}] },
    ]);
  });

  it('adds up what someone gets back and owes', () => {
    const line = (from: string, to: string, minor: number, currency = 'JPY') => ({
      from,
      to,
      minor,
      currency,
      repayments: [],
    });
    const owed = [line('a', 'me', 500), line('me', 'b', 200), line('me', 'c', 9, 'EUR')];
    expect(standing(owed, 'me')).toEqual([
      ['JPY', 300],
      ['EUR', -9],
    ]);
    expect(standing([line('a', 'me', 5), line('me', 'b', 5)], 'me')).toEqual([]);
  });

  it('knows a share only when every rate is known', () => {
    const [a, b] = [uuid7(), uuid7()];
    const bill = (currency: string, totalMinor: number): Purchase => ({
      day: '2027-04-06',
      currency,
      totalMinor,
      payer: a,
      shares: equalShares(totalMinor, [a, b]),
    });
    const bills = [bill('EUR', 1000), bill('JPY', 2000)];
    expect(shareIn(bills, b, 'EUR')).toBeUndefined();
    expect(shareIn(bills, b, 'EUR', () => 0.006)).toBe(1100);
    expect(shareIn(bills, uuid7(), 'EUR')).toBe(0);
  });
});

it.each(['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr', 'de', 'es'])(
  'fills a store with valid %s samples',
  async (locale) => {
    const store = memoryStore();
    await addSamples(store, locale, now);
    const trips = readTrips(store.getSnapshot().records, now);
    expect(trips.map((t) => t.phase.kind)).toEqual([
      'now',
      'upcoming',
      'upcoming',
      'undated',
      'past',
    ]);
    const trip = readTrip(store.getSnapshot().records, trips[0]!.record.id, now)!;
    expect(trip.days).toHaveLength(7);
    expect(trip.next?.record.payload.itineraryV1.kind).not.toBe('stay');
    expect(trip.ideas).toHaveLength(5);
    expect(trip.days.flatMap(({ stops }) => stops)).toHaveLength(22);
    expect(
      transfers(
        trip.purchases.map((p) => ({ id: p.id, purchase: p.payload.purchase })),
        [],
      ),
    ).not.toHaveLength(0);
  },
);

it('tells two people with the same face apart', async () => {
  const { store, read } = await kyoto();
  const { zoneId, people } = read();
  await store.write(
    zoneId,
    people.map(({ id }) => ({ kind: 'update', id, patch: { emoji: '☀️' } })),
  );
  expect(read().people.map((person) => faceOf(person).emoji)).toEqual(['☀️', '🐰']);
  // What they chose stays as it is.
  expect(read().people[1]!.payload.emoji).toBe('☀️');
});

it('takes out the examples and nothing else', async () => {
  const store = memoryStore();
  const { id } = await createTrip(store, {
    title: 'Mine',
    scene: 'arch',
    people: ['Me'],
    details: {},
  });
  await addSamples(store, 'en', now);
  expect(hasSamples(store)).toBe(true);
  await removeSamples(store);
  expect(hasSamples(store)).toBe(false);
  const { records } = store.getSnapshot();
  expect(readTrips(records, now).map((trip) => trip.record.id)).toEqual([id]);
  expect(records).toHaveLength(2);
});

it.each([
  ['京都', 'Asia/Tokyo', 'JPY', 'tower'],
  ['去冰岛看极光', 'Atlantic/Reykjavik', 'ISK', 'mountain'],
  ['New York', 'America/New_York', 'USD', 'city'],
  ['Lisbon, Portugal', 'Europe/Lisbon', 'EUR', 'bridge'],
  ['A week in Kyoto', 'Asia/Tokyo', 'JPY', 'tower'],
  ['South Africa', 'Africa/Johannesburg', 'ZAR', 'coast'],
])('guesses local time and money for %s', (text, timeZone, currency, scene) => {
  expect(guessPlace(text)).toEqual({ timeZone, currency, scene });
  expect(isZone(timeZone)).toBe(true);
});
it('does not guess an unknown place', () => {
  expect(guessPlace('Nowhere')).toBeUndefined();
  expect(guessPlace('')).toBeUndefined();
});

describe('one currency', () => {
  const [lin, mia] = [uuid7(), uuid7()];
  const bill = (currency: string, totalMinor: number, payer: string, day: string) => ({
    id: uuid7(),
    purchase: { day, currency, totalMinor, payer, shares: equalShares(totalMinor, [lin, mia]) },
  });
  const bills = [
    bill('JPY', 10_000, lin, '2027-04-05'),
    bill('EUR', 4000, mia, '2027-04-05'),
    bill('JPY', 2000, lin, '2027-04-06'),
  ];
  const rateOf = (currency: string, day: string) =>
    currency === 'JPY' ? (day === '2027-04-05' ? 0.006 : 0.007) : undefined;

  it('takes each expense at the rate of its day', () => {
    const each = transfers(bills, []);
    expect(each).toHaveLength(2);
    expect(
      totalIn(
        bills.map((one) => one.purchase),
        'EUR',
        rateOf,
      ),
    ).toBe(6000 + 4000 + 1400);
    // Mia owes 30 and 7 euros, and Lin owes 20.
    const [line, ...rest] = transfersIn(each, bills, 'EUR', rateOf)!;
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ from: mia, to: lin, currency: 'EUR', minor: 1700 });
    // Paying the line settles every debt behind it, in its own currency.
    const paid = line!.repayments.map((row) => ({ ...row, day: '2027-04-08' }));
    expect(transfers(bills, paid)).toEqual([]);
  });

  it('says nothing while a rate is missing', () => {
    const each = transfers(bills, []);
    expect(transfersIn(each, bills, 'USD', rateOf)).toBeUndefined();
    expect(
      totalIn(
        bills.map((one) => one.purchase),
        'USD',
        rateOf,
      ),
    ).toBeUndefined();
  });
});

describe('a trip of someone else', () => {
  it('knows who reads it and what they may do', async () => {
    const { store, read } = await kyoto();
    const { record, zoneId, people, me, owner, readOnly } = read();
    expect([me?.payload.name, owner, readOnly]).toEqual(['Lin', undefined, false]);
    const zones = { [zoneId]: { role: 'view' as const, owner: { name: 'Lin' } } };
    const asMia = () =>
      readTrip(store.getSnapshot().records, record.id, now, { me: 'account-mia', zones })!;
    expect(asMia()).toMatchObject({ me: undefined, owner: 'Lin', readOnly: true });
    await store.write(zoneId, [
      { kind: 'update', id: people[1]!.id, patch: { member: 'account-mia' } },
    ]);
    expect(asMia().me?.payload.name).toBe('Mia');
    await store.write(zoneId, [
      { kind: 'update', id: people[0]!.id, patch: { member: 'account-lin' } },
    ]);
    expect(asMia().me?.payload.name).toBe('Mia');
    expect(
      readTrip(store.getSnapshot().records, record.id, now, { me: 'other', zones: {} })!.me,
    ).toBeUndefined();
  });
});

it('tells yen from yuan, and dollars from dollars', () => {
  expect(formatMoney(9840, 'JPY', 'zh-Hans')).toBe('JP¥9,840');
  expect(formatMoney(6000, 'CNY', 'zh-Hans')).toBe('¥60');
  expect(formatMoney(6000, 'CNY', 'en')).toBe('CN¥60');
  expect(formatMoney(6000, 'USD', 'zh-Hans')).toBe('$60');
  expect(formatMoney(6000, 'USD', 'zh-Hant')).toBe('US$60');
});

it('takes several things for the list from one line', () => {
  expect(itemsIn('护照、充电器、雨伞')).toEqual(['护照', '充电器', '雨伞']);
  expect(itemsIn('Passport, charger, umbrella')).toEqual(['Passport', 'charger', 'umbrella']);
  expect(itemsIn('Call the hotel, they close at 8')).toEqual(['Call the hotel, they close at 8']);
  expect(itemsIn('Change 1,000 yen')).toEqual(['Change 1,000 yen']);
});
