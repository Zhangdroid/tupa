import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { memoryStore, type RecordStore, type Write } from '@tupa/app-web/records';
import { serverDevices } from '@tupa/app-web/records/testing';
import { addDays, today } from '@tupa/app-web/time';
import {
  addHabit,
  changeHabit,
  countTrip,
  endBreak,
  keepSeen,
  mark,
  orderHabits,
  removeHabit,
  takeBreak,
} from './actions';
import { app } from './app';
import { briefOf } from './brief';
import {
  dayOf,
  hardestDay,
  isDue,
  keptLately,
  monthType,
  nextRound,
  readHouse,
  rowOf,
  stateOf,
  tripType,
  usualTime,
  type Habit,
  type Rhythm,
} from './model';
import { addSamples, addSampleTrip, hasSamples, removeSamples } from './samples';

// A Thursday. Weeks begin on Monday.
const now = '2026-12-24';
const ago = (days: number) => addDays(now, -days);
let store: RecordStore;
const house = (from = store, on = now) =>
  readHouse(from.getSnapshot().records, from.getSnapshot().zones, on);
const get = (title = 'Read') => house().habits.find((one) => one.title === title)!;
const start = (rhythm: Partial<Rhythm> = {}, from = ago(27), title = 'Read') =>
  addHabit(store, { title, rhythm: { count: 1, ...rhythm } }, from);
const tick = (days: readonly number[], habit: Habit = get()) =>
  Promise.all(days.map((one) => mark(store, habit, ago(one), () => 1)));
const trip = (from: number, to: number) =>
  store.createZone('Trip', {
    type: tripType,
    payload: { title: 'Porto', tripV1: { startDay: ago(from), endDay: ago(to) } },
  });
const range = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, at) => from - at);

beforeEach(() => {
  store = memoryStore();
});

describe('the order of the habits', () => {
  it('is an own one until the time of day counts again', async () => {
    for (const title of ['Read', 'Run', 'Sleep']) await start({}, now, title);
    const titles = () => house().habits.map(({ title }) => title);
    const before = titles();
    const own = house().habits.map(({ id }) => id);
    await orderHabits(store, house().habits, [own[2]!, own[0]!, own[1]!]);
    expect(titles()).toEqual([before[2], before[0], before[1]]);
    // A new one goes to the end and moves nothing.
    await start({}, now, 'Stretch');
    expect(titles().at(-1)).toBe('Stretch');
    await orderHabits(store, house().habits);
    expect(house().habits.some(({ record }) => 'order' in record.payload)).toBe(false);
  });
});

describe('what a day was', () => {
  it('counts a trip for a habit that begins on it', async () => {
    await trip(2, -2);
    await start({ times: 2 }, now);
    await tick([0]);
    expect(stateOf(get(), now, now)).toBe('done');
  });

  it('keeps what was done on the day a break begins', async () => {
    await start();
    await tick(range(27, 0));
    await takeBreak(store, [get()], now);
    expect(keptLately(get(), now)).toEqual({ done: 28, of: 28 });
  });
  it('holds nothing against today before it is over', async () => {
    await start();
    await tick(range(27, 1));
    expect(stateOf(get(), now, now)).toBe('open');
    expect(keptLately(get(), now)).toEqual({ done: 27, of: 27 });
    expect(rowOf(get(), now, 1)).toEqual({ unit: 'day', now: 27, longest: 27 });
    await tick([0]);
    expect(keptLately(get(), now)).toEqual({ done: 28, of: 28 });
    expect(rowOf(get(), now, 1).now).toBe(28);
  });
  it('loses one day for one missed day', async () => {
    await start();
    await tick([...range(27, 4), 2, 1, 0]);
    expect(keptLately(get(), now)).toEqual({ done: 27, of: 28 });
    expect(rowOf(get(), now, 1)).toMatchObject({ now: 3, longest: 24 });
  });
  it('asks only on its weekdays', async () => {
    await start({ days: [1, 4] });
    expect(stateOf(get(), now, now)).toBe('open');
    expect(stateOf(get(), ago(1), now)).toBe('free');
    await tick([0, 3, 7]);
    expect(rowOf(get(), now, 1).now).toBe(3);
    // The last four weeks have four Mondays and four Thursdays.
    expect(keptLately(get(), now)).toEqual({ done: 3, of: 8 });
  });
  it('counts up to several times a day', async () => {
    await start({ count: 8 }, now, 'Water');
    const habit = get('Water');
    // Quick touches add up, although none has seen the others.
    await Promise.all(
      range(7, 1).map(() => mark(store, habit, now, (count) => count + 1, '09:00')),
    );
    expect(get('Water').marks.get(now)).toMatchObject({ count: 7, at: '09:00' });
    expect(stateOf(get('Water'), now, now)).toBe('open');
    await mark(store, habit, now, (count) => count + 1);
    expect(stateOf(get('Water'), now, now)).toBe('done');
    expect(store.getSnapshot().records.filter(({ type }) => type === monthType)).toHaveLength(1);
  });
});

describe('so many times a week', () => {
  it('is due only when no day is left to spare', async () => {
    await start({ times: 3 }, ago(30), 'Run');
    // From Thursday to Sunday there are four days for three runs.
    expect(isDue(get('Run'), now, now, 1)).toBe(false);
    const friday = addDays(now, 1);
    expect(isDue(house(store, friday).habits[0]!, friday, friday, 1)).toBe(true);
    await tick([1], get('Run'));
    expect(isDue(house(store, friday).habits[0]!, friday, friday, 1)).toBe(false);
  });
  it('counts weeks in a row, and the week that is not over never breaks it', async () => {
    await start({ times: 3 }, ago(24), 'Run');
    await tick([24, 23, 22, 17, 15, 12, 10, 9, 8, 7], get('Run'));
    expect(rowOf(get('Run'), now, 1)).toEqual({ unit: 'week', now: 3, longest: 3 });
    // 10 runs in 24 days, which asked for 10.
    expect(keptLately(get('Run'), now)).toEqual({ done: 10, of: 10 });
  });
  it('waits once it has had its times', async () => {
    await start({ times: 2 }, ago(24), 'Run');
    await tick([3, 2], get('Run'));
    expect(dayOf(house(), now, now, 1).others).toHaveLength(1);
    await tick([0], get('Run'));
    expect(dayOf(house(), now, now, 1).week).toHaveLength(1);
  });
});

describe('days that count for nothing', () => {
  it('leaves out the days of a trip, also those that were done', async () => {
    await start();
    await tick([...range(27, 11), 8, ...range(6, 1)]);
    expect(keptLately(get(), now)).toEqual({ done: 24, of: 27 });
    await trip(10, 7);
    expect(keptLately(get(), now)).toEqual({ done: 23, of: 23 });
    expect(rowOf(get(), now, 1).now).toBe(23);
    const { id } = house().trips[0]!;
    await countTrip(store, house().habits, id, true);
    expect(keptLately(get(), now).of).toBe(27);
    await countTrip(store, house().habits, id, false);
    expect(keptLately(get(), now).of).toBe(23);
  });
  it('does not take a stay of months for a trip', async () => {
    await start();
    await trip(60, 1);
    expect(keptLately(get(), now).of).toBe(27);
  });
  it('rests from a day in the past, and starts again', async () => {
    await start();
    await tick(range(27, 5));
    const undo = await takeBreak(store, [get()], ago(4));
    expect(keptLately(get(), now)).toEqual({ done: 23, of: 23 });
    expect(dayOf(house(), now, now, 1)).toMatchObject({ rows: [], resting: [{ title: 'Read' }] });
    await undo();
    expect(keptLately(get(), now)).toEqual({ done: 23, of: 27 });
    await takeBreak(store, [get()], ago(4));
    await endBreak(store, [get()], now);
    expect(get().rests).toEqual([{ from: ago(4), to: ago(1) }]);
    expect(rowOf(get(), now, 1).now).toBe(23);
    expect(stateOf(get(), now, now)).toBe('open');
    // A break that began today never was.
    await takeBreak(store, [get()], now);
    await endBreak(store, [get()], now);
    expect(get().rests).toHaveLength(1);
  });
});

describe('changes', () => {
  it('judges the days before by the rhythm that was true then', async () => {
    await start({ days: [1, 4] });
    await tick([0, 3, 7, 10, 14, 17, 21, 24]);
    await changeHabit(store, get(), { title: 'Read', rhythm: { count: 1 } }, now);
    expect(keptLately(get(), now)).toEqual({ done: 8, of: 8 });
    // Changed twice on one day, it has one rhythm for that day.
    await changeHabit(store, get(), { title: 'Read', rhythm: { count: 2 } }, now);
    expect(get().rhythms).toHaveLength(2);
    await changeHabit(store, get(), { title: 'Read more', rhythm: { count: 2 } }, now);
    expect(get('Read more').rhythms).toHaveLength(2);
  });
  it('begins earlier when an earlier day is filled in', async () => {
    await start({}, now);
    await tick([3]);
    expect(get().from).toBe(ago(3));
    expect(keptLately(get(), now)).toEqual({ done: 1, of: 3 });
  });
  it('deletes the months with the habit and brings them back', async () => {
    await start();
    await tick([27, 1]);
    const undo = await removeHabit(store, get());
    expect(store.getSnapshot().records).toHaveLength(0);
    await undo();
    expect(get().marks.size).toBe(2);
  });
});

describe('what the days say', () => {
  it('knows the usual time from ticks of the day itself, and sorts by it', async () => {
    await start({}, ago(27), 'Read');
    await start({}, ago(27), 'Stretch');
    for (const day of range(9, 1)) {
      await mark(store, get('Read'), ago(day), () => 1, '22:10');
      await mark(store, get('Stretch'), ago(day), () => 1, day === 9 ? '12:00' : '07:10');
    }
    expect(usualTime(get('Stretch'), now)).toBe(430);
    expect(house().habits.map(({ title }) => title)).toEqual(['Stretch', 'Read']);
  });
  it('names a weekday only when it is clearly harder', async () => {
    await start({}, ago(69));
    await tick(range(69, 1));
    expect(hardestDay(get(), now)).toBeUndefined();
    // The last five Sundays.
    for (const day of [4, 11, 18, 25, 32]) await mark(store, get(), ago(day), () => 0);
    expect(hardestDay(get(), now)).toEqual({ day: 0, done: 5, of: 10 });
  });
  it('notices a round number before it is there', async () => {
    await start({}, ago(29));
    await tick(range(29, 1));
    const brief = () => briefOf(house(), dayOf(house(), now, now, 1), now, 1);
    expect(nextRound(get(), now, 1)).toBe(30);
    expect(brief()).toMatchObject({
      brief: { say: 'open' },
      notice: { say: 'week', done: 6, of: 6 },
    });
    await tick([0]);
    expect(brief()).toEqual({
      ...{ brief: { say: 'allDone', count: 1 } },
      ...{ notice: { say: 'week', done: 7, of: 7 } },
    });
    expect(nextRound(get(), now, 1)).toBeUndefined();
    await trip(0, 0);
    expect(brief().notice).toMatchObject({ say: 'trip' });
  });
});

describe('what other apps know', () => {
  const opened = (days: number, hour = 21) => `${ago(days)}T${hour}:00:00.000Z`;
  it('ticks by itself, keeps it, and lets a hand correct it', async () => {
    await addHabit(store, { title: 'Read', rhythm: { count: 1 }, source: 'book' }, ago(9));
    const [bookId] = await store.write(store.getSnapshot().home!, [
      { kind: 'create', type: 'tupa.book', payload: { title: 'Walden' } },
    ]);
    const [file] = await store.write(store.getSnapshot().home!, [
      {
        ...{ kind: 'create', type: 'app.book.file' },
        payload: { bookId: bookId!, opened: opened(1, 12), days: [ago(3), ago(20)] },
      },
    ]);
    expect(get().marks.get(ago(1))).toEqual({ count: 1, by: 'Walden' });
    // From before the habit began.
    expect(get().marks.has(ago(20))).toBe(false);
    await keepSeen(store, house().habits);
    await store.write(store.getSnapshot().home!, [
      { kind: 'update', id: file!, patch: { opened: opened(0, 12), days: [] } },
    ]);
    expect([...get().marks.keys()].sort()).toEqual([ago(3), ago(1), now]);
    await mark(store, get(), ago(1), () => 0);
    expect(get().marks.get(ago(1))).toMatchObject({ count: 0 });
    await keepSeen(store, house().habits);
    expect(get().marks.get(ago(1))).toMatchObject({ count: 0 });
  });

  it('counts a photo on the day where it was taken, whatever the clock says here', async () => {
    await addHabit(store, { title: 'Photo', rhythm: { count: 1 }, source: 'photo' }, ago(9));
    const take = (takenAt: string): Write => ({
      ...{ kind: 'create', type: 'tupa.photo' },
      payload: { title: 'Kyoto', assetId: 'a'.repeat(64), takenAt },
    });
    await store.write(store.getSnapshot().home!, [
      take(`${ago(2)}T07:00:00+14:00`),
      take(`${ago(5)}T23:00:00-11:00`),
    ]);
    expect([...get('Photo').marks.keys()].sort()).toEqual([ago(5), ago(2)]);
  });
});

it('keeps the days of two devices that began a month without a connection', async () => {
  const { directory, types, personal } = app;
  const { device } = await serverDevices({ directory, app: 'habits', types: types!, personal });
  const [phone, computer] = [device(), device()];
  await phone.sync();
  await addHabit(phone, { title: 'Read', rhythm: { count: 1 } }, now);
  await phone.sync();
  await computer.sync();
  const on = (one: RecordStore) => house(one).habits[0]!;
  await mark(phone, on(phone), now, () => 1);
  await mark(computer, on(computer), ago(1), () => 1);
  for (const one of [phone, computer, phone]) await one.sync();
  expect([...on(phone).marks.keys()].sort()).toEqual([ago(1), now]);
  await mark(phone, on(phone), now, () => 0);
  for (const one of [phone, computer]) await one.sync();
  expect(on(computer).marks.get(now)?.count).toBe(0);
  expect(phone.getSnapshot().sync).toBe('synced');
  await Promise.all([phone.close(), computer.close()]);
});

it('adds examples and takes only those out', async () => {
  const day = today();
  await addSampleTrip(store, 'en');
  await addHabit(store, { title: 'Mine', rhythm: { count: 1 } }, day);
  await addSamples(store, 'en');
  const { habits } = house(store, day);
  expect(habits).toHaveLength(9);
  expect(
    rowOf(
      habits.find(({ title }) => title.startsWith('Stretch'))!,
      day,
      1,
    ).now,
  ).toBe(29);
  expect(habits.find(({ title }) => title === 'Read')!.marks.get(addDays(day, -1))?.by).toBe(
    'Walden',
  );
  await removeSamples(store);
  expect(hasSamples(store)).toBe(false);
  expect(house(store, day).habits.map(({ title }) => title)).toEqual(['Mine']);
});
