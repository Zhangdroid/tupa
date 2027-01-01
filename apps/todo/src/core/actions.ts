import type { CloudRecord, Payload } from '@tupa/schemas';
import type { RecordStore } from '@tupa/app-web/records';
import { tick as tickBox, itemsOf, readNote } from '@tupa/app-web/notes';
import { addDays, daysBetween, deviceZone, toInstant } from '@tupa/app-web/time';
import { taskType, type Line, type Trip } from './model';
import { nextTime, type Repeat } from './repeat';

export interface TaskInput {
  title: string;
  notes?: string;
  day?: string | undefined;
  time?: string | undefined;
  repeat?: Repeat | undefined;
  /** So many days before the trip, which is then set too. */
  lead?: number | undefined;
  trip?: Trip | undefined;
  /** On the list of the trip, where everyone in it sees it. Otherwise it stays with this person. */
  onList?: boolean | undefined;
}

export const longestTitle = 300;

/** A day, or the time with its distance to UTC, so that it says both the moment and what the clock shows. */
export function dueOf(day: string, time?: string) {
  if (!time) return day;
  const wall = Date.parse(`${day}T${time}:00Z`);
  const offset = Math.round((wall - Date.parse(toInstant(day, time, deviceZone()))) / 60_000);
  const [hours, minutes] = [Math.floor(Math.abs(offset) / 60), Math.abs(offset) % 60];
  const two = (value: number) => String(value).padStart(2, '0');
  return `${day}T${time}:00${offset < 0 ? '-' : '+'}${two(hours)}:${two(minutes)}`;
}

const optional = [
  'notes',
  'tripId',
  'due',
  'daysBefore',
  'repeat',
  'dueBefore',
  'lastDone',
] as const;
/** Where it is kept. A trip that only this person is in has no list that others see. */
const zoneOf = ({ trip, onList = !trip?.shared }: TaskInput, home: string) =>
  trip && onList && !trip.locked ? trip.zoneId : home;

function payloadOf(input: TaskInput, home: string): Payload {
  const { title, notes = '', day, time, repeat, lead, trip } = input;
  const isOwn = zoneOf(input, home) === home;
  const isBefore = Boolean(trip) && lead !== undefined;
  return {
    title: title.trim().slice(0, longestTitle),
    ...(notes.trim() && { notes: notes.trim() }),
    ...(isBefore ? { daysBefore: lead! } : day && { due: dueOf(day, time) }),
    ...(trip && isOwn && { tripId: trip.id }),
    // Trip knows no repetition, so a tick there would end it.
    ...(repeat && day && !isBefore && isOwn && { repeat: { ...repeat, from: repeat.from ?? day } }),
  };
}

/** Puts these fields back as they were in the record. */
const back = (record: CloudRecord, fields: readonly string[]) => {
  const has = fields.filter((field) => Object.hasOwn(record.payload, field));
  return {
    kind: 'update',
    id: record.id,
    patch: Object.fromEntries(has.map((field) => [field, record.payload[field]!])),
    unset: fields.filter((field) => !has.includes(field)),
  } as const;
};

/** Several at once, such as a pasted list. */
export async function addTasks(store: RecordStore, inputs: readonly TaskInput[]) {
  const home = store.getSnapshot().home!;
  const added: { zoneId: string; id: string }[] = [];
  for (const [zoneId, some] of Map.groupBy(inputs, (input) => zoneOf(input, home))) {
    const ids = await store.write(
      zoneId,
      some.map((input) => ({ kind: 'create', type: taskType, payload: payloadOf(input, home) })),
    );
    added.push(...ids.map((id) => ({ zoneId, id })));
  }
  return added;
}

export async function changeTask(store: RecordStore, line: Line, input: TaskInput) {
  const record = line.record!;
  const home = store.getSnapshot().home!;
  const zoneId = zoneOf(input, home);
  const next = payloadOf(input, home);
  if (zoneId !== record.zoneId) {
    // The new one first, so that an interruption leaves two instead of none.
    const { payload } = record;
    const rest = Object.fromEntries(
      Object.entries(payload).filter(([field]) => !(optional as readonly string[]).includes(field)),
    );
    await store.write(zoneId, [{ kind: 'create', type: taskType, payload: { ...rest, ...next } }]);
    await store.write(record.zoneId, [{ kind: 'remove', id: record.id }]);
    return;
  }
  // Nothing about the last time is lost while the rhythm stays the same.
  const keeps = line.repeat && input.repeat ? ['dueBefore', 'lastDone'] : [];
  await store.write(zoneId, [
    {
      ...{ kind: 'update', id: record.id, patch: next },
      unset: optional.filter((field) => !(field in next) && !keeps.includes(field)),
    },
  ]);
}

/** Ticks a line off where it was written, or takes the tick back. */
export async function tick(
  store: RecordStore,
  line: Line,
  done: boolean,
  today: string,
  now = new Date(),
) {
  if (line.box) {
    const { id, zoneId } = line.box.note;
    // The note may have changed since the page was drawn, so the words decide and not the number alone.
    const record = store.getSnapshot().records.find((one) => one.id === id);
    if (!record) return;
    const note = readNote(record);
    const same = itemsOf(note).filter(({ words }) => words === line.title);
    const box = same.find(({ index }) => index === line.box!.index) ?? same[0];
    if (!box) return;
    const content = tickBox(note.content, box.index, done);
    await store.write(zoneId, [
      { kind: 'update', id, patch: { content, editedAt: now.toISOString() } },
    ]);
    return;
  }
  const record = line.record!;
  const { id, zoneId, payload } = record;
  if (line.repeat && line.day) {
    if (done) {
      const next = nextTime(line.repeat, line.day > today ? line.day : today);
      const due = dueOf(next, line.time);
      const patch = { due, lastDone: today, dueBefore: dueOf(line.day, line.time) };
      await store.write(zoneId, [{ kind: 'update', id, patch }]);
    } else if (payload.lastDone === today && typeof payload.dueBefore === 'string') {
      const patch = { due: payload.dueBefore };
      await store.write(zoneId, [{ kind: 'update', id, patch, unset: ['lastDone', 'dueBefore'] }]);
    } else await store.write(zoneId, [{ kind: 'update', id, patch: { done } }]);
    return;
  }
  await store.write(zoneId, [
    done
      ? { kind: 'update', id, patch: { done, doneAt: now.toISOString() } }
      : { kind: 'update', id, patch: { done }, unset: ['doneAt'] },
  ]);
}

/**
 * What goes to the next day with one press. A box in a note has no day, and what others see is not
 * moved for them.
 */
export const canMove = (line: Line) =>
  Boolean(line.record) && !line.locked && !line.done && !line.shared;

/** Moves lines to a day, with their times. Returns how to bring them back. */
export async function moveTo(store: RecordStore, lines: readonly Line[], day: string) {
  const groups = [...Map.groupBy(lines, ({ record }) => record!.zoneId)];
  for (const [zoneId, some] of groups)
    await store.write(
      zoneId,
      some.map(({ record, time, lead, trip }) => {
        const { id } = record!;
        // What is counted from the departure stays so, and follows the trip.
        const left = trip?.from ? daysBetween(day, trip.from) : -1;
        return lead !== undefined && left >= 0
          ? { kind: 'update', id, patch: { daysBefore: left } }
          : { kind: 'update', id, patch: { due: dueOf(day, time) }, unset: ['daysBefore'] };
      }),
    );
  return async () => {
    for (const [zoneId, some] of groups)
      await store.write(
        zoneId,
        some.map(({ record }) => back(record!, ['due', 'daysBefore'])),
      );
  };
}
/** Which lines someone can put in order. A time has its place already, and a note its own order. */
export const canOrder = (line: Line) =>
  Boolean(line.record) && !line.locked && !line.done && !line.time;
export async function orderLines(
  store: RecordStore,
  lines: readonly Line[],
  keys: readonly string[],
) {
  const places = new Map(keys.map((key, at) => [key, at + 1]));
  const moved = lines.filter(({ key, order }) => places.get(key) !== order);
  for (const [zoneId, some] of Map.groupBy(moved, ({ record }) => record!.zoneId))
    await store.write(
      zoneId,
      some.map(({ key }) => ({ kind: 'update', id: key, patch: { order: places.get(key)! } })),
    );
}

export const tomorrow = (today: string) => addDays(today, 1);

/** Returns how to bring it back. */
export async function removeTask(store: RecordStore, { record }: Line) {
  const { zoneId, id } = record!;
  await store.write(zoneId, [{ kind: 'remove', id }]);
  return () => store.write(zoneId, [{ kind: 'restore', id }]);
}
