import type { Payload } from '@tupa/schemas';
import type { IconName } from '@tupa/controls';
import type { RecordStore, Write } from '@tupa/app-web/records';
import { addDays } from '@tupa/app-web/time';
import {
  habitType,
  isResting,
  monthType,
  most,
  readTrips,
  rhythmOn,
  type Habit,
  type Mark,
  type Rest,
  type Rhythm,
  type Since,
  type Source,
} from './model';

export interface HabitInput {
  title: string;
  icon?: IconName | undefined;
  rhythm: Rhythm;
  source?: Source | undefined;
}

const homeOf = (store: RecordStore) => store.getSnapshot().home!;

// Each touch looks at what the one before it has written, so they wait for each other.
let last: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const next = last.then(work, work);
  last = next.catch(() => {});
  return next;
};

const monthOf = (store: RecordStore, habitId: string, day: string) =>
  store
    .getSnapshot()
    .records.filter(
      ({ type, payload }) =>
        type === monthType && payload.habitId === habitId && payload.month === day.slice(0, 7),
    );

function writeMarks(store: RecordStore, habitId: string, marks: readonly [string, Mark][]) {
  const writes: Write[] = [];
  for (const [month, days] of Map.groupBy(marks, ([day]) => day.slice(0, 7))) {
    const patch = Object.fromEntries(days.map(([day, mark]) => [day, { ...mark }])) as Payload;
    const own = monthOf(store, habitId, `${month}-01`);
    // Two records of one month both take it, so that they agree.
    for (const { id } of own) writes.push({ kind: 'update', id, patch });
    if (!own.length)
      writes.push({ kind: 'create', type: monthType, payload: { habitId, month, ...patch } });
  }
  return writes;
}

/**
 * Sets how often something was done on a day. `change` gets what is there at that moment, so quick
 * touches add up. The clock is kept only for the day itself: who ticks off last night in the morning
 * does not read in the morning.
 */
export const mark = (
  store: RecordStore,
  habit: Habit,
  day: string,
  change: (count: number) => number,
  at?: string,
) =>
  inTurn(async () => {
    const [stored] = monthOf(store, habit.id, day)
      .toSorted((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .map(({ payload }) => payload[day] as unknown as Mark | undefined)
      .filter((one) => one !== undefined);
    const before = stored?.count ?? habit.marks.get(day)?.count ?? 0;
    const count = Math.max(0, Math.min(most.count, change(before)));
    if (count === before) return;
    await store.write(
      habit.zoneId,
      writeMarks(store, habit.id, [[day, { count, ...(at && count > before && { at }) }]]),
    );
  });

/** Another app may forget when it was used, so what it said is kept as soon as it is seen. */
export const keepSeen = (store: RecordStore, habits: readonly Habit[]) =>
  inTurn(async () => {
    for (const habit of habits) {
      const fresh = [...habit.marks].filter(
        ([day, { by }]) =>
          by && !monthOf(store, habit.id, day).some(({ payload }) => payload[day] !== undefined),
      );
      if (fresh.length) await store.write(habit.zoneId, writeMarks(store, habit.id, fresh));
    }
  });

const clean = ({ days, times, count }: Rhythm): Rhythm => ({
  count,
  ...(times && times < 7
    ? { times }
    : days && days.length > 0 && days.length < 7 && { days: days.toSorted((a, b) => a - b) }),
});
const isSame = (a: Rhythm, b: Rhythm) => JSON.stringify(clean(a)) === JSON.stringify(clean(b));

export async function addHabit(store: RecordStore, input: HabitInput, now: string) {
  const { title, icon, rhythm, source } = input;
  // Who begins on a trip means to do it there.
  const { records, zones } = store.getSnapshot();
  const counted = readTrips(records, zones)
    .filter(({ from, to }) => from <= now && now <= to)
    .map(({ id }) => id);
  const [id] = await store.write(homeOf(store), [
    {
      ...{ kind: 'create', type: habitType },
      payload: {
        ...{ title: title.trim().slice(0, most.title), from: now },
        rhythms: [{ from: now, ...clean(rhythm) }],
        ...(icon && { icon }),
        ...(source && { source }),
        ...(counted.length > 0 && { counted }),
      } as unknown as Payload,
    },
  ]);
  return id!;
}

/** A new rhythm counts from today. The days before keep the one that was true then. */
export function changeHabit(store: RecordStore, habit: Habit, input: HabitInput, now: string) {
  const { title, icon, rhythm, source } = input;
  const before = rhythmOn(habit, now);
  const rhythms: Since[] = isSame(before, rhythm)
    ? habit.rhythms
    : [...habit.rhythms.filter(({ from }) => from < now), { from: now, ...clean(rhythm) }];
  const patch = {
    ...{ title: title.trim().slice(0, most.title), rhythms },
    ...(icon && { icon }),
    ...(source && { source }),
  } as unknown as Payload;
  const unset = [...(icon ? [] : ['icon']), ...(source ? [] : ['source'])].filter(
    (key) => habit.record.payload[key] !== undefined,
  );
  return store.write(habit.zoneId, [{ kind: 'update', id: habit.id, patch, unset }]);
}

const setRests = (store: RecordStore, all: readonly { habit: Habit; rests: Rest[] }[]) =>
  store.write(
    homeOf(store),
    all.map(({ habit, rests }) => ({
      ...{ kind: 'update', id: habit.id },
      patch: { rests } as unknown as Payload,
    })),
  );

/** From this day on nothing is counted, until someone starts again. Returns the way back. */
export async function takeBreak(store: RecordStore, habits: readonly Habit[], from: string) {
  const some = habits.filter((habit) => !isResting(habit, from));
  await setRests(
    store,
    some.map((habit) => ({
      habit,
      rests: [
        ...habit.rests.filter((one) => one.from < from),
        { from: from < habit.from ? habit.from : from },
      ],
    })),
  );
  return () =>
    setRests(
      store,
      some.map((habit) => ({ habit, rests: habit.rests })),
    );
}
export async function endBreak(store: RecordStore, habits: readonly Habit[], now: string) {
  await setRests(
    store,
    habits.map((habit) => ({
      habit,
      rests: habit.rests.flatMap((one) =>
        one.to && one.to < now ? [one] : one.from < now ? [{ ...one, to: addDays(now, -1) }] : [],
      ),
    })),
  );
  return () =>
    setRests(
      store,
      habits.map((habit) => ({ habit, rests: habit.rests })),
    );
}

/** Whether the days of a trip count like any other. */
export const countTrip = (
  store: RecordStore,
  habits: readonly Habit[],
  tripId: string,
  counts: boolean,
) =>
  store.write(
    homeOf(store),
    habits.map(({ id, counted }) => ({
      ...{ kind: 'update', id },
      patch: {
        counted: [...counted.filter((one) => one !== tripId), ...(counts ? [tripId] : [])],
      },
    })),
  );

/** Its months go with it, and come back with it. */
export async function removeHabit(store: RecordStore, { id, zoneId }: Habit) {
  // A month can have begun since the page was drawn.
  const ids = store
    .getSnapshot()
    .records.filter(({ type, payload }) => type === monthType && payload.habitId === id)
    .map((one) => one.id);
  ids.push(id);
  await store.write(
    zoneId,
    ids.map((id) => ({ kind: 'remove', id })),
  );
  return () =>
    store.write(
      zoneId,
      ids.toReversed().map((id) => ({ kind: 'restore', id })),
    );
}

/** Puts the habits in this order. Without ids they stand by the time of day again. */
export async function orderHabits(
  store: RecordStore,
  habits: readonly Habit[],
  ids?: readonly string[],
) {
  const places = new Map(ids?.map((id, at) => [id, at + 1]));
  const writes = habits
    .filter(({ id, record }) => record.payload.order !== places.get(id))
    .map(({ id }): Write =>
      places.has(id)
        ? { kind: 'update', id, patch: { order: places.get(id)! } }
        : { kind: 'update', id, patch: {}, unset: ['order'] },
    );
  if (writes.length) await store.write(homeOf(store), writes);
}
