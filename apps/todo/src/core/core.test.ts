import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { noteType } from '@tupa/app-web/notes';
import { memoryStore, type RecordStore } from '@tupa/app-web/records';
import { serverDevices } from '@tupa/app-web/records/testing';
import { addDays, today } from '@tupa/app-web/time';
import {
  addTasks,
  canMove,
  canOrder,
  changeTask,
  moveTo,
  orderLines,
  removeTask,
  tick,
} from './actions';
import { app } from './app';
import { briefOf, dueSince, nextOf, suggest } from './brief';
import { boardOf, findLines, readDue, taskType, travelerType, tripType, type Line } from './model';
import { addSamples, addSampleTrip, hasSamples, removeSamples } from './samples';
import { sightOf } from './sight';

const day = today();
const on = (days: number) => addDays(day, days);
let store: RecordStore;
const board = (held?: Set<string>, now = day) => {
  const { records, zones } = store.getSnapshot();
  return boardOf(records, zones, now, Date.now(), held);
};
const line = (title: string) => board().lines.find((one) => one.title === title)!;
const titles = (lines: readonly Line[]) => lines.map(({ title }) => title);
const trip = async (title: string, from: string, to: string, people: string[] = []) => {
  const { zoneId } = await store.createZone(
    title,
    { type: tripType, payload: { title, tripV1: { startDay: from, endDay: to } } },
    people.map((name) => ({ type: travelerType, payload: { name } })),
  );
  return {
    zoneId,
    list: (title: string, more = {}) =>
      store.write(zoneId, [{ kind: 'create', type: taskType, payload: { title, ...more } }]),
    get: () =>
      board().trips.find(({ of }) => of.zoneId === zoneId)?.of ??
      board().lines.find((one) => one.trip?.zoneId === zoneId)!.trip!,
  };
};
beforeEach(() => {
  store = memoryStore([], undefined, app.personal);
});

describe('where a line stands', () => {
  it('has each line once: at its day, or else at its place', async () => {
    const kyoto = await trip('Kyoto', on(10), on(15));
    await kyoto.list('Pack');
    await kyoto.list('Passport', { daysBefore: 12 });
    await kyoto.list('Tickets', { daysBefore: 8 });
    await store.write(store.getSnapshot().home!, [
      {
        ...{ kind: 'create', type: noteType },
        payload: { title: 'Dinner', content: 'Hi\n- [ ] Chairs\n- [x] Pot' },
      },
    ]);
    await addTasks(store, [
      { title: 'Late', day, time: '20:00' },
      { title: 'Early', day, time: '08:00' },
      { title: 'Sometime' },
      { title: 'Old', day: on(-3) },
    ]);
    const all = board();
    expect(titles(all.today)).toEqual(['Early', 'Late', 'Old', 'Passport']);
    expect(all.ahead.map(({ of, lines }) => [of, titles(lines)])).toEqual([[on(2), ['Tickets']]]);
    expect(all.trips.map(({ lines }) => titles(lines))).toEqual([['Pack']]);
    expect(all.notes.map(({ lines }) => titles(lines))).toEqual([['Chairs']]);
    expect(titles(all.any)).toEqual(['Sometime']);
  });

  it('keeps an order of ones own, with what is new at its usual end', async () => {
    await addTasks(store, [{ title: 'A' }, { title: 'B' }, { title: 'C' }]);
    await addTasks(store, [
      { title: 'X', day },
      { title: 'Y', day },
    ]);
    await addTasks(store, [{ title: 'Noon', day, time: '12:00' }]);
    const { any, today } = board();
    expect([titles(any), titles(today)]).toEqual([
      ['C', 'B', 'A'],
      ['Noon', 'X', 'Y'],
    ]);
    expect(titles(today.filter(canOrder))).toEqual(['X', 'Y']);
    const keys = (some: readonly Line[], ...names: string[]) =>
      names.map((name) => some.find(({ title }) => title === name)!.key);
    await orderLines(store, any, keys(any, 'A', 'C', 'B'));
    await orderLines(store, today.filter(canOrder), keys(today, 'Y', 'X'));
    await addTasks(store, [{ title: 'New' }, { title: 'Z', day }]);
    expect(titles(board().any)).toEqual(['New', 'A', 'C', 'B']);
    expect(titles(board().today)).toEqual(['Noon', 'Y', 'X', 'Z']);
  });

  it('finds a line by its words, its notes and its trip, the open ones first', async () => {
    const kyoto = await trip('Kyoto', on(10), on(15));
    await kyoto.list('Pack the Crème');
    await addTasks(store, [
      { title: 'Buy creme', day },
      { title: 'Call', notes: 'about Kyoto' },
    ]);
    await tick(store, line('Buy creme'), true, day);
    const found = (query: string) => titles(findLines(board().lines, query));
    expect(found('creme')).toEqual(['Pack the Crème', 'Buy creme']);
    expect(found('kyoto').toSorted()).toEqual(['Call', 'Pack the Crème']);
    expect(found('kyoto creme')).toEqual(['Pack the Crème']);
    expect(found('tax')).toEqual([]);
  });

  it('follows the trip when it moves', async () => {
    // Trip is the one that writes trips.
    const inside = { types: [taskType], write: [taskType, tripType] };
    store = memoryStore([], undefined, { ...app.personal!, inside });
    const kyoto = await trip('Kyoto', on(10), on(15));
    await kyoto.list('Passport', { daysBefore: 7 });
    expect(line('Passport').day).toBe(on(3));
    const { id } = store.getSnapshot().records.find(({ type }) => type === tripType)!;
    const patch = { tripV1: { startDay: on(20), endDay: on(22) } };
    await store.write(kyoto.zoneId, [{ kind: 'update', id, patch }]);
    expect(line('Passport').day).toBe(on(13));
  });

  it('keeps what has a day of its own after the trip, and leaves the old packing list', async () => {
    const past = await trip('Lisbon', on(-9), on(-2));
    await past.list('Socks');
    await past.list('Sunscreen', { daysBefore: 1 });
    await past.list('Return the car papers', { due: on(1) });
    expect(titles(board().lines)).toEqual(['Return the car papers']);
  });

  it('holds a line in its place while the page is open', async () => {
    await addTasks(store, [{ title: 'A', day }]);
    const { key } = line('A');
    await tick(store, line('A'), true, day);
    expect(titles(board(new Set([key])).today)).toEqual(['A']);
    expect(titles(board().today)).toEqual([]);
    expect(titles(board().done)).toEqual(['A']);
    expect(titles(board(undefined, on(1)).before)).toEqual(['A']);
  });

  it('reads the clock as it was written', () => {
    expect(readDue('2026-05-02T10:00:00+09:00')).toEqual({ day: '2026-05-02', time: '10:00' });
    expect(readDue('2026-05-02')).toEqual({ day: '2026-05-02' });
    expect(readDue('soon')).toEqual({});
    expect(readDue(7)).toEqual({});
  });
});

describe('ticking off', () => {
  it('takes a tick back', async () => {
    await addTasks(store, [{ title: 'A', day }]);
    await tick(store, line('A'), true, day);
    expect(line('A')).toMatchObject({ done: true, doneDay: day });
    await tick(store, line('A'), false, day);
    expect(line('A').done).toBe(false);
    expect(line('A').record!.payload).not.toHaveProperty('doneAt');
  });

  it('moves what comes again to its next day, and back', async () => {
    await addTasks(store, [
      { title: 'Plants', day: on(-9), time: '08:00', repeat: { unit: 'week', every: 1 } },
    ]);
    await tick(store, line('Plants'), true, day);
    expect(line('Plants')).toMatchObject({ done: true, day: on(-9) });
    expect(titles(board().done)).toEqual(['Plants']);
    // What was missed is not made up for.
    const later = board(undefined, on(1));
    expect(
      later.ahead.concat(later.today.length ? [{ of: on(1), lines: later.today }] : []),
    ).toEqual([expect.objectContaining({ of: on(5) })]);
    await tick(store, line('Plants'), false, day);
    expect(line('Plants')).toMatchObject({ done: false, day: on(-9), time: '08:00' });
  });

  it('ticks a box in the text of the note, also after its lines moved', async () => {
    const zone = store.getSnapshot().home!;
    const [id] = await store.write(zone, [
      {
        ...{ kind: 'create', type: noteType },
        payload: { title: 'N', content: '- [ ] One\n- [ ] Two' },
      },
    ]);
    const two = line('Two');
    await store.write(zone, [
      { kind: 'update', id: id!, patch: { content: '- [ ] New\n- [ ] One\n- [ ] Two' } },
    ]);
    await tick(store, two, true, day);
    const { content } = store.getSnapshot().records[0]!.payload;
    expect(content).toBe('- [ ] New\n- [ ] One\n- [x] Two');
  });
});

describe('changing', () => {
  it('puts a line on the list of a trip, and takes it off', async () => {
    const kyoto = await trip('Kyoto', on(10), on(12));
    await addTasks(store, [{ title: 'Pack', day: on(1), notes: 'Warm' }]);
    await changeTask(store, line('Pack'), { title: 'Pack', lead: 1, trip: kyoto.get() });
    expect(line('Pack')).toMatchObject({ day: on(9), lead: 1, notes: '' });
    expect(line('Pack').record!.zoneId).toBe(kyoto.zoneId);
    await changeTask(store, line('Pack'), { title: 'Pack all' });
    expect(titles(board().any)).toEqual(['Pack all']);
    expect(board().lines).toHaveLength(1);
  });

  it('shows nothing to the others in a trip until someone says so', async () => {
    const lisbon = await trip('Lisbon', on(20), on(25), ['Me', 'Mia']);
    expect(lisbon.get().shared).toBe(true);
    await addTasks(store, [{ title: 'Present for Mia', lead: 3, trip: lisbon.get() }]);
    expect(line('Present for Mia')).toMatchObject({ shared: false, day: on(17) });
    expect(line('Present for Mia').record!.zoneId).toBe(store.getSnapshot().home);
    await addTasks(store, [{ title: 'Taxi', trip: lisbon.get(), onList: true }]);
    expect(line('Taxi')).toMatchObject({ shared: true });
    expect(line('Taxi').record!.zoneId).toBe(lisbon.zoneId);
  });

  it('moves the rest to tomorrow and back, but not what others see', async () => {
    const lisbon = await trip('Lisbon', on(3), on(5), ['Me', 'Mia']);
    await addTasks(store, [
      { title: 'A', day: on(-1), time: '09:00' },
      { title: 'Passport', lead: 3, trip: lisbon.get() },
      { title: 'Taxi', lead: 3, trip: lisbon.get(), onList: true },
    ]);
    const rest = board().today.filter(canMove);
    expect(titles(rest).toSorted()).toEqual(['A', 'Passport']);
    const undo = await moveTo(store, rest, on(1));
    expect(line('A')).toMatchObject({ day: on(1), time: '09:00' });
    // It still follows the trip.
    expect(line('Passport')).toMatchObject({ day: on(1), lead: 2 });
    expect(titles(board().today)).toEqual(['Taxi']);
    await undo();
    expect(line('A')).toMatchObject({ day: on(-1), time: '09:00' });
    expect(line('Passport').lead).toBe(3);
  });

  it('brings back what was deleted', async () => {
    await addTasks(store, [{ title: 'A' }]);
    const undo = await removeTask(store, line('A'));
    expect(board().lines).toEqual([]);
    await undo();
    expect(titles(board().any)).toEqual(['A']);
  });
});

it('says how the day stands, and what comes next', async () => {
  const at = (clock: string) => ({ day, clock });
  expect(briefOf(board(), at('09:00'))).toEqual({ say: 'free' });
  await addTasks(store, [
    { title: 'A', day, time: '08:00' },
    { title: 'B', day, time: '17:00' },
    { title: 'C', day: on(-1), time: '19:00' },
  ]);
  expect(briefOf(board(), at('09:00'))).toEqual({ say: 'open', count: 3, late: 2 });
  expect(nextOf(board(), at('09:00'))?.title).toBe('B');
  expect(nextOf(board(), at('17:01'))).toBeUndefined();
  for (const title of ['A', 'B', 'C']) await tick(store, line(title), true, day);
  expect(briefOf(board(), at('18:00'))).toEqual({ say: 'allDone', count: 3 });
  expect(briefOf(board(), at('18:00'), true)).toEqual({ say: 'moved' });
});

it('reminds once, when the time comes', async () => {
  await addTasks(store, [
    { title: 'A', day, time: '08:00' },
    { title: 'B', day, time: '09:00' },
    { title: 'C', day },
  ]);
  const due = (last: string, clock: string, before = day) =>
    dueSince(board().today, { day: before, clock: last }, { day, clock }).map(({ title }) => title);
  expect(due('07:59', '08:00')).toEqual(['A']);
  expect(due('08:00', '08:01')).toEqual([]);
  // The computer slept.
  expect(due('07:00', '09:30')).toEqual(['A', 'B']);
  expect(due('23:59', '08:00', on(-1))).toEqual(['A']);
  await tick(store, line('A'), true, day);
  expect(due('07:59', '08:00')).toEqual([]);
});

it('suggests only what there is still time for and what is not there yet', async () => {
  const kyoto = await trip('Kyoto', on(5), on(9));
  const names = () => suggest(board(), kyoto.get(), day, 'US', (name) => name);
  expect(names()).toEqual([
    { title: 'adapter', lead: 3 },
    { title: 'neighbor', lead: 3 },
    { title: 'checkIn', lead: 1 },
  ]);
  await addTasks(store, [{ title: 'adapter', lead: 3, trip: kyoto.get() }]);
  expect(names().map(({ title }) => title)).toEqual(['neighbor', 'checkIn']);
});

it('has a picture for what a line is about', () => {
  expect(sightOf({ title: 'Call the dentist' })).toBe('person');
  expect(sightOf({ title: 'Recall something' })).toBe('check');
  expect(sightOf({ title: '收拾行李' })).toBe('suitcase');
});

it.each(['en', 'zh-Hans'])('takes its examples out again: %s', async (locale) => {
  await addSampleTrip(store, locale);
  await addTasks(store, [{ title: 'Mine' }]);
  await addSamples(store, locale);
  const all = board();
  expect(all.today).toHaveLength(5);
  for (const place of [all.done, all.ahead, all.trips, all.notes, all.any, all.before])
    expect(place.length).toBeGreaterThan(0);
  await removeSamples(store);
  expect(hasSamples(store)).toBe(false);
  expect(titles(board().any)).toEqual(['Mine']);
});

it('is accepted by a server', async () => {
  const { device } = await serverDevices({ directory: app.directory, personal: app.personal });
  const real = device();
  const trips = device({ directory: tripType });
  store = real;
  // Trip creates the zone. To-do may only change its tasks.
  await addSampleTrip({ ...real, createZone: (...args) => trips.createZone(...args) }, 'en');
  await trips.sync();
  await trips.close();
  await real.sync();
  await addSamples(store, 'en');
  const { any } = board();
  await orderLines(store, any, any.map(({ key }) => key).toReversed());
  await tick(store, line('Pack lunch for tomorrow'), true, day);
  await tick(store, line('Choose the music'), true, day);
  await tick(store, line('Tell the bank we travel'), true, day);
  await real.sync();
  expect(store.getSnapshot()).toMatchObject({ pending: 0, sync: 'synced' });
  await real.close();
});
