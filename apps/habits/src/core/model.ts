import type { CloudRecord } from '@tupa/schemas';
import { appDeclaration } from '@tupa/schemas/apps';
import { localDay } from '@tupa/schemas/trip';
import type { IconName } from '@tupa/controls';
import { addDays, dayRange, daysBetween, deviceZone } from '@tupa/app-web/time';
import declared from '../../shared/types.json';

export const habitType = 'app.habits.habit';
/** One month of one habit, with a field for each day, so two devices never overwrite each other’s days. */
export const monthType = 'app.habits.month';
export const tripType = 'tupa.trip';
export const photoType = 'tupa.photo';
export const bookType = 'tupa.book';
export const bookFileType = 'app.book.file';
export const bookEntryType = 'app.book.entry';
/** Which fields mean something to search and to an assistant. */
export const { types } = appDeclaration.parse({ version: 2, appId: 'app.habits', types: declared });

/** How often: on these weekdays, where 0 is Sunday, or so many times a week on any of them. */
export interface Rhythm {
  /** Every day without `days` and `times`. */
  days?: number[];
  times?: number;
  /** So many times on one day, such as eight glasses. */
  count: number;
}
/** A rhythm counts from its day on. The days before are judged by the one that was true then. */
export interface Since extends Rhythm {
  from: string;
}
export interface Rest {
  from: string;
  /** The last day. Without it, the habit still rests. */
  to?: string;
}
export interface Mark {
  count: number;
  /** What the clock showed when it was ticked off on the day itself, such as 07:10. */
  at?: string;
  /** It came from another app. The words name what it was, such as a book. */
  by?: string;
}
export const sources = ['book', 'photo'] as const;
/** The app whose records tick a habit off. */
export type Source = (typeof sources)[number];

export interface Habit {
  id: string;
  zoneId: string;
  title: string;
  icon?: IconName;
  /** Its first day. */
  from: string;
  /** In the order of their days, and never empty. */
  rhythms: Since[];
  rests: Rest[];
  source?: Source;
  /** Days of trips, which count for nothing. A trip that someone keeps going on is not in here. */
  away: ReadonlySet<string>;
  /** The trips whose days count like any other. */
  counted: readonly string[];
  /** What was done, by day. Days that other apps know are in here too. */
  marks: ReadonlyMap<string, Mark>;
  /** The records of its months. */
  months: readonly CloudRecord[];
  record: CloudRecord;
  sample: boolean;
}
export interface Trip {
  id: string;
  title: string;
  from: string;
  to: string;
}
export interface House {
  /** In the order of the day: what is usually done first stands first. */
  habits: Habit[];
  trips: Trip[];
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown) => (Array.isArray(value) ? value : []);
const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value));
const whole = (value: unknown, from: number, to: number) =>
  Number.isInteger(value) && (value as number) >= from && (value as number) <= to
    ? (value as number)
    : undefined;

export const most = { count: 99, title: 120 };
export const weekdayOf = (day: string) => new Date(day).getUTCDay();

/** A record can come from a newer version or an assistant, so nothing is taken for granted. */
function readRhythm(value: unknown, start: string): Since {
  const { from, days, times, count } = object(value);
  const some = [...new Set(list(days).filter((day) => whole(day, 0, 6) !== undefined))].sort(
    (a, b) => Number(a) - Number(b),
  );
  const often = whole(times, 1, 6);
  return {
    from: isDay(from) ? from : start,
    count: whole(count, 1, most.count) ?? 1,
    ...(often
      ? { times: often }
      : some.length > 0 && some.length < 7 && { days: some as number[] }),
  };
}

/** One day can be in two records when two devices began the month at the same time. The later one counts. */
function readMarks(months: readonly CloudRecord[]) {
  const marks = new Map<string, Mark & { clock: string }>();
  for (const { payload, clocks, updatedAt } of months)
    for (const [day, value] of Object.entries(payload)) {
      if (!isDay(day)) continue;
      const { count, at, by } = object(value);
      const clock = clocks[`p:${day}`] ?? updatedAt;
      if ((marks.get(day)?.clock ?? '') > clock) continue;
      marks.set(day, {
        ...{ clock, count: whole(count, 0, most.count) ?? 0 },
        ...(/^\d\d:\d\d$/.test(text(at)) && { at: text(at) }),
        ...(text(by) && { by: text(by) }),
      });
    }
  return marks;
}

/** The days on which another app was used, with the name of what it was. */
function readSeen(records: readonly CloudRecord[]) {
  const seen: Record<Source, Map<string, string>> = { book: new Map(), photo: new Map() };
  const here = deviceZone();
  const dayOf = (at: unknown) =>
    Number.isNaN(Date.parse(text(at)))
      ? undefined
      : localDay(new Date(text(at)).toISOString(), here);
  const books = new Map(
    records
      .filter(({ type }) => type === bookType)
      .map(({ id, payload }) => [id, text(payload.title)]),
  );
  for (const { type, payload } of records) {
    if (type === photoType) {
      // The day where it was taken, as Photos shows it, also after flying home.
      const day = text(payload.takenAt).slice(0, 10);
      if (isDay(day)) seen.photo.set(day, text(payload.title));
    } else if (type === bookFileType || type === bookEntryType) {
      const name = books.get(text(payload.bookId)) || text(payload.name);
      const last = type === bookFileType ? dayOf(payload.opened) : payload.day;
      for (const day of [...list(payload.days), last]) if (isDay(day)) seen.book.set(day, name);
    }
  }
  return seen;
}

/** A stay of months is a life there, and habits belong to it. */
const longestTrip = 28;
export function readTrips(
  records: readonly CloudRecord[],
  zones: Readonly<Record<string, { role: string }>>,
): Trip[] {
  return records.flatMap(({ id, zoneId, type, payload }) => {
    if (type !== tripType || zones[zoneId]?.role === 'view') return [];
    const { startDay, endDay, archived } = object(payload.tripV1);
    if (!isDay(startDay) || archived) return [];
    const to = isDay(endDay) && endDay >= startDay ? endDay : startDay;
    return daysBetween(startDay, to) < longestTrip
      ? [{ id, title: text(payload.title), from: startDay, to }]
      : [];
  });
}

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
/** The clock time around which it is mostly done, once a few days have said it. */
export function usualTime({ marks }: Habit, before: string, enough = 5): number | undefined {
  const times = [...marks]
    .filter(([day, { at, count }]) => at && count && day < before)
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .slice(0, 30)
    .map(([, { at }]) => minutes(at!))
    .sort((a, b) => a - b);
  if (times.length < enough) return undefined;
  return times[Math.floor(times.length / 2)];
}

export function readHouse(
  records: readonly CloudRecord[],
  zones: Readonly<Record<string, { role: string }>>,
  now: string,
): House {
  const months = Map.groupBy(
    records.filter(({ type }) => type === monthType),
    ({ payload }) => text(payload.habitId),
  );
  const seen = readSeen(records);
  const trips = readTrips(records, zones);
  const habits = records
    .filter(({ type }) => type === habitType)
    .map((record): Habit => {
      const { id, zoneId, payload, createdAt } = record;
      const own = months.get(id) ?? [];
      const marks = new Map<string, Mark>(readMarks(own));
      const made = isDay(payload.from) ? payload.from : localDay(createdAt, deviceZone());
      const first = [...marks].filter(([, { count }]) => count).map(([day]) => day);
      const from = [made, ...first].reduce((a, b) => (a < b ? a : b));
      const rhythms = list(payload.rhythms)
        .map((one) => readRhythm(one, from))
        .sort((a, b) => a.from.localeCompare(b.from));
      if (!rhythms.length) rhythms.push(readRhythm({}, from));
      const source = sources.find((one) => one === payload.source);
      const counted = list(payload.counted).map(text);
      const habit: Habit = {
        ...{ id, zoneId, record, months: own, marks, from, rhythms, counted },
        away: new Set(
          trips.flatMap(({ id, from, to }) => (counted.includes(id) ? [] : dayRange(from, to))),
        ),
        title: text(payload.title),
        rests: list(payload.rests)
          .map(object)
          .flatMap(({ from, to }) => (isDay(from) ? [{ from, ...(isDay(to) && { to }) }] : [])),
        ...(text(payload.icon) && { icon: text(payload.icon) as IconName }),
        ...(source && { source }),
        sample: payload.sample === true,
      };
      if (source)
        for (const [day, by] of seen[source])
          // What a hand has set for a day stands.
          if (day >= made && day <= now && !marks.has(day))
            marks.set(day, { count: rhythmOn(habit, day).count, by });
      return habit;
    });
  const order = new Map(habits.map((habit) => [habit.id, usualTime(habit, now, 3) ?? 9999]));
  const own = ({ record }: Habit) =>
    typeof record.payload.order === 'number' ? record.payload.order : Infinity;
  // As someone wants it. Otherwise the one that is usually done first stands first.
  habits.sort(
    (a, b) =>
      (own(a) === own(b) ? 0 : own(a) - own(b)) ||
      order.get(a.id)! - order.get(b.id)! ||
      a.id.localeCompare(b.id),
  );
  return { habits, trips };
}

/** The rhythm that was true on this day. */
export const rhythmOn = ({ rhythms }: Pick<Habit, 'rhythms'>, day: string): Since =>
  rhythms.findLast(({ from }) => from <= day) ?? rhythms[0]!;
export const isResting = ({ rests }: Pick<Habit, 'rests'>, day: string) =>
  rests.some(({ from, to }) => from <= day && (!to || to >= day));

/**
 * What a day was for a habit. `free`: nothing was planned. `left-out`: a trip, a break or before it began, so
 * it counts for nothing. `open`: today, which is not over yet.
 */
export type State = 'done' | 'missed' | 'open' | 'free' | 'left-out';

export const isDone = (habit: Habit, day: string) =>
  (habit.marks.get(day)?.count ?? 0) >= rhythmOn(habit, day).count;

export function stateOf(habit: Habit, day: string, now: string): State {
  if (day > now) return 'free';
  if (habit.away.has(day) || day < habit.from) return 'left-out';
  // What was done before a break began that day stays done.
  if (
    isResting(habit, day) &&
    !(isDone(habit, day) && habit.rests.some(({ from }) => from === day))
  )
    return 'left-out';
  if (isDone(habit, day)) return 'done';
  const { days, times } = rhythmOn(habit, day);
  if (times || (days && !days.includes(weekdayOf(day)))) return 'free';
  return day === now ? 'open' : 'missed';
}

export const weekOf = (day: string, weekStart: number) =>
  addDays(day, -((weekdayOf(day) - weekStart + 7) % 7));

/** So many times a week: how often it was done in this week, and how often is asked. */
export function weekFor(habit: Habit, day: string, now: string, weekStart: number) {
  const first = weekOf(day, weekStart);
  const last = addDays(first, 6);
  const { days, times = days?.length ?? 7 } = rhythmOn(habit, last);
  let [done, room, left] = [0, 0, 0];
  for (let at = first; at <= last; at = addDays(at, 1)) {
    if (habit.away.has(at) || isResting(habit, at) || at < habit.from) continue;
    room++;
    if (isDone(habit, at)) done++;
    else if (at >= now) left++;
  }
  return { done, of: Math.min(times, room), left };
}

/** Whether it has to be done on this day. Of so many times a week, only when there is no day to spare. */
export function isDue(habit: Habit, day: string, now: string, weekStart: number) {
  const state = stateOf(habit, day, now);
  if (state !== 'free' || day !== now || !rhythmOn(habit, day).times)
    return state === 'open' || state === 'missed';
  const { done, of, left } = weekFor(habit, day, now, weekStart);
  return done < of && of - done >= left;
}

/** Whether this day could not be spared, also once it is done, so that a line stays in its place. */
const isNeeded = (habit: Habit, day: string, now: string, weekStart: number) => {
  if (day !== now || !isDone(habit, day)) return isDue(habit, day, now, weekStart);
  const { done, of, left } = weekFor(habit, day, now, weekStart);
  return of - done + 1 >= left + 1;
};

export interface Kept {
  done: number;
  of: number;
}
/** How much was kept from one day to another. Today counts once it is done. */
export function keptIn(habit: Habit, from: string, to: string, now: string): Kept {
  let [done, of, asked] = [0, 0, 0];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const state = stateOf(habit, day, now);
    const { days, times } = rhythmOn(habit, day);
    if (times) {
      if (state === 'done') done++;
      if (state === 'done' || (state === 'free' && day < now)) asked += times / 7;
    } else if (state === 'done' && (!days || days.includes(weekdayOf(day)))) {
      done++;
      of++;
    } else if (state === 'missed') of++;
  }
  // Four runs in a week of three are fine, but no more than all of it.
  of += Math.round(asked);
  return {
    done: Math.min(done, Math.max(of, asked ? 1 : 0)),
    of: Math.max(of, done && asked ? 1 : 0),
  };
}
/** Four weeks: long enough for one bad day not to matter, and short enough to feel this one. */
export const lately = 28;
export const keptLately = (habit: Habit, now: string) =>
  keptIn(habit, addDays(now, 1 - lately), now, now);

export interface Row {
  /** Days, or weeks for so many times a week. */
  unit: 'day' | 'week';
  now: number;
  longest: number;
}
/** In a row until now, and the longest ever. Days that count for nothing neither add nor end it. */
export function rowOf(habit: Habit, now: string, weekStart: number): Row {
  let [row, longest] = [0, 0];
  const step = (kept: boolean) => {
    row = kept ? row + 1 : 0;
    longest = Math.max(longest, row);
  };
  if (rhythmOn(habit, now).times) {
    const last = weekOf(now, weekStart);
    for (let week = weekOf(habit.from, weekStart); week <= last; week = addDays(week, 7)) {
      const { done, of } = weekFor(habit, week, now, weekStart);
      if (of && (done >= of || week < last)) step(done >= of);
    }
    return { unit: 'week', now: row, longest };
  }
  for (let day = habit.from; day <= now; day = addDays(day, 1)) {
    const state = stateOf(habit, day, now);
    if (state === 'done' || state === 'missed') step(state === 'done');
  }
  return { unit: 'day', now: row, longest };
}

/** The habits of one day: what was asked of it, or done on it. */
export interface Day {
  day: string;
  /** Those that stand in the list of this day. */
  rows: Habit[];
  /** Those of so many times a week that can still wait. */
  week: Habit[];
  /** The others, which wait for another day of the week or have had their times. */
  others: Habit[];
  resting: Habit[];
  /** How many things the day asked for, and how many were done. */
  of: number;
  done: number;
  /** The trip that this day belongs to, and whether its days are left out. */
  trip?: Trip & { counts: boolean };
}
export function dayOf({ habits, trips }: House, day: string, now: string, weekStart: number): Day {
  const all: Day = { day, rows: [], week: [], others: [], resting: [], of: 0, done: 0 };
  for (const habit of habits) {
    if (isResting(habit, day)) {
      if (isResting(habit, now)) all.resting.push(habit);
      if (stateOf(habit, day, now) === 'done') {
        all.done++;
        all.of++;
      }
      continue;
    }
    // A day before the first one can be filled in on the page of the habit.
    if (day < habit.from) continue;
    const { days, times } = rhythmOn(habit, day);
    const done = isDone(habit, day);
    if (done) all.done++;
    if (done || isDue(habit, day, now, weekStart)) all.of++;
    const had = (habit.marks.get(day)?.count ?? 0) > 0;
    const isWanted = times
      ? weekFor(habit, day, now, weekStart).done < times
      : !days || days.includes(weekdayOf(day));
    if (!had && !isWanted) all.others.push(habit);
    else if (times && !isNeeded(habit, day, now, weekStart)) all.week.push(habit);
    else all.rows.push(habit);
  }
  const trip = trips.find(({ from, to }) => from <= day && day <= to);
  const counts = !habits.some(({ away }) => away.has(day));
  return { ...all, ...(trip && { trip: { ...trip, counts } }) };
}

/** How often each weekday was kept, over a year. For the hardest one there must be enough of them. */
export function weekdaysOf(habit: Habit, now: string): Kept[] {
  const all = Array.from({ length: 7 }, () => ({ done: 0, of: 0 }));
  for (let back = 0; back < 364; back++) {
    const day = addDays(now, -back);
    if (day < habit.from) break;
    const state = stateOf(habit, day, now);
    if (state !== 'done' && state !== 'missed') continue;
    const one = all[weekdayOf(day)]!;
    one.of++;
    if (state === 'done') one.done++;
  }
  return all;
}
/** The one weekday that is clearly harder than the others. */
export function hardestDay(habit: Habit, now: string): (Kept & { day: number }) | undefined {
  if (rhythmOn(habit, now).times) return undefined;
  const all = weekdaysOf(habit, now)
    .map((one, day) => ({ ...one, day }))
    .filter(({ of }) => of >= 6)
    .sort((a, b) => a.done / a.of - b.done / b.of);
  const [first, second] = all;
  return first && second && first.done / first.of < second.done / second.of - 0.08
    ? first
    : undefined;
}

/** The first of the days that were missed without one in between that was kept, until yesterday. */
export function firstMissed(habit: Habit, now: string): string | undefined {
  let first: string | undefined;
  for (let day = addDays(now, -1); day >= habit.from; day = addDays(day, -1)) {
    const state = stateOf(habit, day, now);
    if (state === 'done' || (state === 'left-out' && isResting(habit, day))) break;
    if (state === 'missed') first = day;
  }
  return first;
}

/** What people tell each other about. */
const round = [7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365, 500, 730, 1000];
/** The round number of days in a row that today would make. */
export function nextRound(habit: Habit, now: string, weekStart: number) {
  const { days, times } = rhythmOn(habit, now);
  if (days || times || stateOf(habit, now, now) !== 'open') return undefined;
  return round.find((days) => days === rowOf(habit, now, weekStart).now + 1);
}
