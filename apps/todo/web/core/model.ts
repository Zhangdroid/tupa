import type { CloudRecord } from '@tupa/schemas';
import { localDay } from '@tupa/schemas/trip';
import { currentNotes, itemsOf, noteType, readNote, type Note } from '@tupa/app-web/notes';
import { addDays, daysBetween, deviceZone, localClock } from '@tupa/app-web/time';
import { readRepeat, type Repeat } from './repeat';

/** The same records as in the list of a trip, so both apps always show the same. */
export const taskType = 'tupa.task';
export const tripType = 'tupa.trip';
export const travelerType = 'tupa.participant';

export interface Trip {
  id: string;
  zoneId: string;
  title: string;
  /** Empty when nobody knows yet. */
  from: string;
  to: string;
  /** Of the place. The days of a trip change when they change there. */
  timeZone?: string | undefined;
  /** Its places, which a line may name as well. */
  places: string[];
  /** The countries, such as PT, where they are known. */
  countries: string[];
  /** Someone shares it to look at only. */
  locked: boolean;
  /** Whether other people are in it, who then see what is on its list. */
  shared: boolean;
}

/** One thing to do, wherever it was written down. */
export interface Line {
  /** Stays the same while the app is open. */
  key: string;
  title: string;
  done: boolean;
  /** The day it was ticked off, as far as that is known. */
  doneDay?: string;
  day?: string;
  time?: string;
  /** So many days before the trip. The day follows from it. */
  lead?: number;
  repeat?: Repeat;
  notes: string;
  /** Where someone has put it among those without a time. */
  order?: number;
  /** The trip that it is for, on its list or only here. */
  trip?: Trip;
  /** It is on the list of a trip that others see. */
  shared: boolean;
  /** A box in this note, counted from the top. */
  box?: { note: Note; index: number };
  /** The record, unless it is a box in a note. */
  record?: CloudRecord;
  locked: boolean;
  sample: boolean;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * The day and the time as they were written. 10:00 stays 10:00 for someone who travels. A time that
 * another app wrote for the whole world is read in the zone of this device.
 */
export function readDue(due: unknown): { day?: string; time?: string } {
  const [, day, time, zone] =
    /^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d)[\d:.]*(Z|[+-]\d\d:\d\d)?)?$/.exec(text(due)) ?? [];
  if (!day || Number.isNaN(Date.parse(day))) return {};
  if (!time) return { day };
  if (zone !== 'Z') return { day, time };
  const here = deviceZone();
  return { day: localDay(text(due), here), time: localClock(text(due), here) };
}

/** When a field was last changed, from the clock of the server or the device. */
const changed = ({ clocks, updatedAt }: CloudRecord, field: string) =>
  Number((clocks[`p:${field}`] ?? updatedAt).slice(0, 13)) || 0;

export function readTrip(record: CloudRecord, { locked = false, shared = false } = {}): Trip {
  const { id, zoneId, payload } = record;
  const { startDay, endDay, destinations, destination, timeZone } = fields(payload.tripV1);
  const places = Array.isArray(destinations) ? destinations.map(fields) : [{ name: destination }];
  const from = text(startDay);
  return {
    ...{ id, zoneId, locked, shared, from },
    title: text(payload.title),
    to: text(endDay) || from,
    timeZone: text(timeZone) || undefined,
    places: places.map(({ name }) => text(name)).filter(Boolean),
    countries: places.map(({ country }) => text(country)).filter(Boolean),
  };
}

function readTask(record: CloudRecord, now: string, trip?: Trip): Line {
  const { payload } = record;
  const repeat = readRepeat(payload.repeat);
  const [due, before] = [readDue(payload.due), readDue(payload.dueBefore)];
  const lead = Number.isInteger(payload.daysBefore) ? (payload.daysBefore as number) : undefined;
  // What comes again has moved on already, but stays ticked for the rest of the day.
  const isDoneToday = Boolean(repeat) && payload.lastDone === now;
  const done = isDoneToday || payload.done === true;
  const { day = lead !== undefined && trip?.from ? addDays(trip.from, -lead) : undefined, time } =
    isDoneToday && before.day ? before : due;
  const at = Date.parse(text(payload.doneAt)) || changed(record, 'done');
  // What came into the list already ticked was done before, but nobody knows when.
  const isKnown = Boolean(payload.doneAt) || at - (Date.parse(record.createdAt) || 0) > 1000;
  return {
    ...{ key: record.id, title: text(payload.title), notes: text(payload.notes), done, record },
    ...((isDoneToday || (done && isKnown)) && {
      doneDay: isDoneToday ? now : localDay(new Date(at).toISOString(), deviceZone()),
    }),
    ...(day && { day }),
    ...(time && { time }),
    ...(lead !== undefined && !due.day && { lead }),
    ...(repeat && { repeat }),
    ...(typeof payload.order === 'number' && { order: payload.order }),
    ...(trip && { trip }),
    shared: Boolean(trip?.shared && trip.zoneId === record.zoneId),
    locked: Boolean(trip?.locked && trip.zoneId === record.zoneId),
    sample: payload.sample === true,
  };
}

/** The place of a line without a day. */
export type Place = 'today' | 'trip' | 'note' | 'any';

export interface Group<Of> {
  of: Of;
  lines: Line[];
}
export interface Board {
  /** What waits today, the next time first. */
  today: Line[];
  /** What was ticked off today, the last one at the end. */
  done: Line[];
  ahead: Group<string>[];
  /** Every trip that is not over and has something without a day, and those that begin soon. */
  trips: Group<Trip>[];
  notes: Group<Note>[];
  any: Line[];
  /** Done before today, the last one first. */
  before: Line[];
  /** All of them, those that are done too. */
  lines: Line[];
}

/** From here on a trip has a place of its own, even with nothing to do for it. */
export const soon = 42;
/** From the day before the departure to the last day. Its list then stands right below today. */
export const isNear = ({ from, to }: Trip, now: string) =>
  Boolean(from) && to >= now && daysBetween(now, from) <= 1;
/** What waited since another day is still for today. */
export const isToday = ({ day }: Line, now: string) => Boolean(day && day <= now);

/** What someone has put in order. What is new since then stands at the end of today, and first below. */
const inOwn = (a: Line, b: Line, fresh: number) => (a.order ?? fresh) - (b.order ?? fresh) || 0;
/** By time, then as someone wants it, then what has waited longest. Ids begin with the time they were made. */
const inOrder = (a: Line, b: Line) =>
  (a.time ?? '99').localeCompare(b.time ?? '99') ||
  inOwn(a, b, 1e9) ||
  (a.day ?? '9').localeCompare(b.day ?? '9') ||
  a.key.localeCompare(b.key);

export function readTrips(
  records: readonly CloudRecord[],
  zones: Readonly<Record<string, { role: string }>>,
  now: string,
) {
  const travelers = Map.groupBy(
    records.filter(({ type }) => type === travelerType),
    ({ zoneId }) => zoneId,
  );
  return records
    .filter(({ type, payload }) => type === tripType && !fields(payload.tripV1).archived)
    .map((record) => {
      const joined = zones[record.zoneId];
      const shared = Boolean(joined) || (travelers.get(record.zoneId)?.length ?? 0) > 1;
      return readTrip(record, { locked: joined?.role === 'view', shared });
    })
    .filter(({ to }) => !to || to >= now)
    .sort((a, b) => (a.from || '9').localeCompare(b.from || '9'));
}

/**
 * Everything to do, each line once: at its day, or else at its place. Lines in `held` were ticked while the
 * page was open, so they stay where they were.
 */
export function boardOf(
  records: readonly CloudRecord[],
  zones: Readonly<Record<string, { role: string }>>,
  now: string,
  time = Date.now(),
  held: ReadonlySet<string> = new Set(),
): Board {
  const trips = readTrips(records, zones, now);
  const inZone = new Map(trips.map((trip) => [trip.zoneId, trip]));
  const byId = new Map(trips.map((trip) => [trip.id, trip]));
  const all = records.filter(({ type }) => type === tripType);
  const old = new Map(
    all.filter(({ id }) => !byId.has(id)).map((record) => [record.zoneId, record]),
  );
  const lines = records.flatMap((record) => {
    if (record.type !== taskType) return [];
    const trip = inZone.get(record.zoneId) ?? byId.get(text(record.payload.tripId));
    const over = old.get(record.zoneId);
    if (!over) return [readTask(record, now, trip)];
    // The socks on the packing list of an old trip greet nobody, but what has a day of its own waits for it.
    const locked = zones[over.zoneId]?.role === 'view';
    const line = readTask(record, now, readTrip(over, { locked }));
    return readDue(record.payload.due).day && !line.done ? [line] : [];
  });
  const notes = records.filter(({ type }) => type === noteType).map(readNote);
  const every = all.map((record) => readTrip(record)).map(({ id, to }) => ({ id, to }));
  for (const note of currentNotes(notes, every, time, now)) {
    const about = note.refs.flatMap(({ id, zoneId }) => byId.get(id) ?? inZone.get(zoneId) ?? []);
    for (const { index, words, done } of itemsOf(note))
      if (words)
        lines.push({
          ...{ key: `${note.id} ${index} ${words}`, title: words, notes: '', done },
          ...(about[0] && { trip: about[0] }),
          ...{ box: { note, index }, shared: false, locked: false, sample: note.sample },
        });
  }

  const board: Board = {
    ...{ today: [], done: [], ahead: [], trips: [], notes: [], any: [], before: [], lines },
  };
  const ahead = new Map<string, Line[]>();
  const about = new Map<string, Line[]>();
  const within = new Map<string, Line[]>();
  const put = (groups: Map<string, Line[]>, key: string, line: Line) =>
    groups.set(key, [...(groups.get(key) ?? []), line]);
  for (const line of lines) {
    if (line.done && !held.has(line.key)) {
      // Nobody knows when a box in a note was ticked.
      if (line.box) continue;
      if (line.doneDay === now) board.done.push(line);
      else board.before.push(line);
    } else if (isToday(line, now)) board.today.push(line);
    else if (line.day) put(ahead, line.day, line);
    else if (line.trip) put(about, line.trip.id, line);
    else if (line.box) put(within, line.box.note.id, line);
    else board.any.push(line);
  }
  const when = ({ record }: Line) =>
    record ? Date.parse(text(record.payload.doneAt)) || changed(record, 'done') : 0;
  board.today.sort(inOrder);
  board.done.sort((a, b) => when(a) - when(b));
  board.before.sort((a, b) => when(b) - when(a));
  // The last one written stands first.
  board.any.sort((a, b) => inOwn(a, b, -1) || b.key.localeCompare(a.key));
  board.ahead = [...ahead]
    .map(([of, some]) => ({ of, lines: some.sort(inOrder) }))
    .sort((a, b) => a.of.localeCompare(b.of));
  board.trips = trips.flatMap((trip) => {
    const some = about.get(trip.id) ?? [];
    const isSoon =
      trip.from && daysBetween(now, trip.from) <= soon && trip.from > now && !trip.locked;
    return some.length || isSoon ? [{ of: trip, lines: some.sort(byPlace) }] : [];
  });
  board.notes = notes.flatMap((note) => {
    const some = within.get(note.id);
    return some ? [{ of: note, lines: some }] : [];
  });
  return board;
}
/** Letters without accents, so that “creme” finds “Crème”. */
const plain = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
/** Every word has to be in the line, its notes or the name of its trip or note. What is open first. */
export function findLines(lines: readonly Line[], query: string) {
  const words = plain(query).split(/\s+/);
  const about = ({ title, notes, trip, box }: Line) =>
    plain([title, notes, trip?.title, box?.note.title].join(' '));
  return lines
    .filter((line) => words.every((word) => about(line).includes(word)))
    .sort((a, b) => Number(a.done) - Number(b.done) || inOrder(a, b));
}
/** The list of the trip as Trip shows it, then the boxes of each note in the order of the note. */
const byPlace = (a: Line, b: Line) =>
  Number(Boolean(a.box)) - Number(Boolean(b.box)) ||
  (a.box && b.box
    ? a.box.note.id.localeCompare(b.box.note.id) || a.box.index - b.box.index
    : a.key.localeCompare(b.key));
