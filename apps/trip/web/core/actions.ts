import type { Payload } from '@tupa/schemas';
import { contributions, type Repayment } from '@tupa/schemas/finance';
import type { ItineraryDetails, TripCover, TripDetails } from '@tupa/schemas/trip';
import type { RecordStore } from '@tupa/app-web/records';
import {
  ideaNotes,
  plannedOf,
  type IdeaRecord,
  type PersonRecord,
  type Planned,
  type PurchaseRecord,
  type Stop,
  type StopKind,
  type StopRecord,
  type TripView,
} from './model';
import { handOver, papersOf } from './papers';
import type { WorldPhoto } from '@tupa/schemas/world';
import { isUneven, splitShares, type Transfer } from './money';
import type { StopDraft } from './sentence';
import { addDays, daysBetween, localClock, toInstant } from './time';

const booked = new Set<StopKind>(['stay', 'flight', 'train']);
/** `undefined` fields are not valid JSON, so leave them out. */
const compact = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== '')) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };

/** The same without `undefined` anywhere, as it will be stored. */
const json = (value: object) => JSON.parse(JSON.stringify(value)) as Payload;

export interface TripInput {
  title: string;
  details: { [K in keyof TripDetails]?: TripDetails[K] | undefined };
  scene: string;
  /** `null` is the drawing, chosen on purpose. Without it, a photo may follow later. */
  photo?: WorldPhoto | null | undefined;
  /** A new picture of the person's own. It takes the place of `photo`. */
  own?: { file: Blob; cover: TripCover } | undefined;
  people: string[];
  /** Marks an example, so that it can be told from what a person wrote. */
  sample?: true;
}

const lookFields = ['photo', 'drawn', 'assetId', 'cover'] as const;
type Looks = { [K in (typeof lookFields)[number]]?: TripView['record']['payload'][K] | undefined };
/** What stands behind a trip: an own picture, a found photo, or the drawing. Only one of them. */
const looks = ({ photo, own }: Pick<TripInput, 'photo' | 'own'>): Looks =>
  own ? { cover: own.cover } : { photo: photo ?? undefined, drawn: photo === null || undefined };

export async function createTrip(store: RecordStore, input: TripInput) {
  return store.createZone(
    'Trip',
    {
      type: 'tupa.trip',
      payload: json({
        title: input.title.trim(),
        scene: input.scene,
        ...looks(input),
        sample: input.sample,
        tripV1: compact(input.details),
      }),
      ...(input.own ? { file: input.own.file } : {}),
    },
    input.people.map((name) => ({ type: 'tupa.participant', payload: { name: name.trim() } })),
  );
}

export type Dates = Pick<TripInput['details'], 'startDay' | 'endDay'>;
/** The same days of the week and of the season, the next time they come. */
export function nextTime({ startDay, endDay = startDay }: Dates, today: string) {
  if (!startDay || !endDay) return undefined;
  // 52 weeks, so that a trip from Friday to Monday stays one.
  const by = 364 * Math.max(1, Math.ceil(daysBetween(startDay, today) / 364));
  return { startDay: addDays(startDay, by), endDay: addDays(endDay, by) };
}

/**
 * By how many days new dates move the plans. A trip moves when both ends go the same way. When only
 * one does, it gets longer or shorter, and a booking keeps its day.
 */
export function daysMoved(before: Dates, after: Dates) {
  if (!before.startDay || !after.startDay) return 0;
  const start = daysBetween(before.startDay, after.startDay);
  const end = daysBetween(before.endDay ?? before.startDay, after.endDay ?? after.startDay);
  return Math.sign(start) === Math.sign(end) ? start : 0;
}

/** What new dates do to the plans, for the form to say before anyone saves them. */
export function datesNote(trip: Pick<TripView, 'details' | 'days'>, after: Dates) {
  const { startDay, endDay } = trip.details;
  const stops = trip.days.flatMap((day) => day.stops);
  if (!startDay || !after.startDay || !stops.length) return;
  if (after.startDay === startDay && (after.endDay ?? after.startDay) === (endDay ?? startDay))
    return;
  const shift = daysMoved(trip.details, after);
  const isIn = (day: string, dates: Dates) =>
    day >= dates.startDay! && day <= (dates.endDay ?? dates.startDay!);
  const leftOut = stops.filter(
    ({ day }) => isIn(day, trip.details) && !isIn(addDays(day, shift), after),
  );
  // A ticket does not move along by itself.
  const rebook = shift
    ? stops.filter(({ record: { payload } }) => payload.itineraryV1.status === 'booked')
    : [];
  return { moves: shift !== 0, rebook: few(rebook), leftOut: few(leftOut) };
}

/** The first three by name, and how many more. */
const few = (stops: readonly Stop[]) =>
  [
    stops
      .slice(0, 3)
      .map(({ record }) => record.payload.title)
      .join(', '),
    ...(stops.length > 3 ? [`+${stops.length - 3}`] : []),
  ].join(' ');

/** Edits the trip itself. Returns how to take new dates back, when there are any. */
export async function updateTrip(
  store: RecordStore,
  trip: TripView,
  input: Pick<TripInput, 'title' | 'details' | 'scene' | 'photo' | 'own'> & {
    /** The own picture that the trip already has stays. */
    keepOwn?: boolean;
  },
) {
  const details = compact({ ...trip.details, ...input.details });
  const shift = daysMoved(trip.details, details);
  const moved = shift ? trip.days.flatMap(({ stops }) => stops.map(({ record }) => record)) : [];
  const before = trip.record.payload;
  const next: Looks = input.keepOwn
    ? { assetId: before.assetId, cover: before.cover }
    : input.photo === undefined && !input.own
      ? { photo: before.photo, drawn: before.drawn }
      : looks(input);
  await store.write(trip.zoneId, [
    {
      kind: 'update',
      id: trip.record.id,
      patch: json({
        title: input.title.trim(),
        scene: input.scene,
        ...next,
        tripV1: details,
      }),
      unset: lookFields.filter(
        (key) =>
          before[key] !== undefined && next[key] === undefined && !(key === 'assetId' && input.own),
      ),
      ...(input.own ? { file: input.own.file } : {}),
    },
    ...moved.map((stop) => ({
      kind: 'update' as const,
      id: stop.id,
      patch: shiftStop(stop, shift),
    })),
  ]);
  const { startDay, endDay } = trip.details;
  if (startDay === details.startDay && endDay === details.endDay) return;
  return () =>
    store.write(trip.zoneId, [
      {
        kind: 'update',
        id: trip.record.id,
        patch: json({ tripV1: { ...details, startDay, endDay } }),
      },
      ...moved.map(({ id, payload: { start, end } }) => ({
        kind: 'update' as const,
        id,
        patch: compact({ start, end }),
      })),
    ]);
}

/** Keep the wall clock, not the elapsed hours, when a plan crosses a clock change. */
function shiftStop({ payload }: StopRecord, days: number) {
  const move = (instant: string, timeZone: string) => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(instant));
    return toInstant(addDays(day, days), localClock(instant, timeZone), timeZone);
  };
  const { timeZone, endTimeZone } = payload.itineraryV1;
  return compact({
    start: move(payload.start, timeZone),
    end: payload.end && move(payload.end, endTimeZone ?? timeZone),
  });
}

/** Moves a plan to another day at the same time on the clock. Returns how to take that back. */
export async function moveStop(
  store: RecordStore,
  trip: Pick<TripView, 'zoneId'>,
  { record, day }: { record: StopRecord; day: string },
  to: string,
): Promise<Undo> {
  const patch = shiftStop(record, daysBetween(day, to));
  await store.write(trip.zoneId, [{ kind: 'update', id: record.id, patch }]);
  return putBack(store, trip.zoneId, record, patch);
}

/**
 * Removes the trip. Returns how to bring it all back. Money keeps its history: the server refuses
 * to delete a payment, the expense it settled, or a person in that expense. Those stay behind
 * unseen, because nothing shows them without the trip.
 */
export async function removeTrip(store: RecordStore, trip: TripView) {
  const kept = trip.purchases.filter((purchase) => purchase.locked);
  const needed = new Set(
    kept.flatMap(({ payload: { purchase } }) =>
      [...contributions(purchase), ...purchase.shares].map((row) => row.participant),
    ),
  );
  // Expenses go before the people in them. The trip itself goes last, so an interruption leaves
  // something to delete again.
  const ids = [
    ...trip.purchases.filter((purchase) => !purchase.locked),
    ...trip.days.flatMap(({ stops }) => stops.map((stop) => stop.record)),
    ...trip.ideas,
    ...trip.papers,
    ...trip.tasks,
    ...trip.people.filter((person) => !needed.has(person.id)),
    trip.record,
  ].map((record) => record.id);
  await store.write(
    trip.zoneId,
    ids.map((id) => ({ kind: 'remove', id })),
  );
  return () =>
    store.write(
      trip.zoneId,
      ids.toReversed().map((id) => ({ kind: 'restore', id })),
    );
}

export interface StopInput {
  title: string;
  kind: StopKind;
  /** No day keeps it as an idea. */
  day: string | undefined;
  /** No time means some time that day. */
  time: string | undefined;
  endTime?: string | undefined;
  /** For a stay or an overnight journey. */
  endDay?: string | undefined;
  place?: string | undefined;
  notes?: string | undefined;
  /** What the form for details adds. A key left out keeps what was saved before. */
  details?: Partial<StopDetails> | undefined;
}
export type StopDetails = {
  [
    K in
      | 'address'
      | 'latitude'
      | 'longitude'
      | 'status'
      | 'confirmation'
      | 'link'
      | 'number'
      | 'seat'
      | 'carrier'
      | 'provider'
      | 'room'
      | 'price'
      | 'people'
      | 'timeZone'
      | 'endTimeZone'
  ]: ItineraryDetails[K] | undefined;
};

type Previous = { idea?: IdeaRecord; stop?: StopRecord };

function stopPayload(input: StopInput & { day: string }, timeZone: string, before?: StopRecord) {
  const itineraryV1 = compact({
    ...before?.payload.itineraryV1,
    kind: input.kind,
    timeZone: before?.payload.itineraryV1.timeZone ?? timeZone,
    place: input.place?.trim(),
    notes: input.notes?.trim(),
    ...input.details,
  }) as ItineraryDetails;
  const start = toInstant(input.day, input.time ?? '12:00', itineraryV1.timeZone);
  let end: string | undefined;
  if (input.time && input.endTime) {
    const endZone = itineraryV1.endTimeZone ?? itineraryV1.timeZone;
    end = toInstant(input.endDay ?? input.day, input.endTime, endZone);
    // Dinner from 22:00 to 00:30 ends the next day.
    if (Date.parse(end) < Date.parse(start) && !input.endDay)
      end = toInstant(addDays(input.day, 1), input.endTime, endZone);
  }
  return compact({
    title: input.title.trim(),
    start,
    end,
    itineraryV1,
    anytime: input.time ? undefined : true,
  }) as Payload;
}

const creation = (kind: StopKind) => ({
  kind: 'create' as const,
  type: booked.has(kind) ? 'tupa.booking' : 'tupa.event',
});
/** The write that adds a plan, for adding many at once. */
export const newStop = (input: StopInput & { day: string }, timeZone: string) => ({
  ...creation(input.kind),
  payload: stopPayload(input, timeZone),
});

/** What a sentence said, on this day. A stay has the usual hours and one night unless it said more. */
export function stopInput(draft: StopDraft, day: string | undefined): StopInput {
  const { title, kind, time, endTime, nights, place, status } = draft;
  const { number, price, people, code: confirmation } = draft;
  const stays = kind === 'stay' && day !== undefined;
  return {
    title,
    kind,
    day,
    time: time ?? (stays ? '15:00' : undefined),
    endTime: endTime ?? (stays ? '11:00' : undefined),
    endDay: stays ? addDays(day, nights ?? 1) : undefined,
    place,
    details: { number, confirmation, price, people, status },
  };
}

/** What an idea keeps in `planV1`, if it has more to keep than its own fields hold. */
function planned(input: StopInput, { idea, stop }: Previous): Planned | undefined {
  const known = stop?.payload.itineraryV1;
  const { time, endTime, ...before }: { [K in keyof Planned]: Planned[K] | undefined } = stop
    ? {
        ...known,
        time: stop.payload.anytime ? undefined : localClock(stop.payload.start, known!.timeZone),
        endTime:
          stop.payload.end && localClock(stop.payload.end, known!.endTimeZone ?? known!.timeZone),
      }
    : ((idea && plannedOf(idea)) ?? {});
  const { kind: _, ...kept } = { ...before, ...input.details };
  // Without details nobody saw a form, so nothing was emptied there.
  const [starts, ends] = input.details ? [input.time, input.endTime] : [time, endTime];
  const plan = compact({
    ...kept,
    place: input.place?.trim(),
    notes: input.notes?.trim(),
    time: input.time ?? starts,
    endTime: input.endTime ?? ends,
  });
  const plain = ['place', 'notes', 'address', 'latitude', 'longitude', 'timeZone', 'endTimeZone'];
  return Object.keys(plan).some((key) => !plain.includes(key)) ? (plan as Planned) : undefined;
}

/**
 * Saves a plan or an idea. Giving an idea a day turns it into a plan, and the other way round.
 * Returns the id of what is new, and how to take it all back.
 */
export async function saveStop(
  store: RecordStore,
  trip: Pick<TripView, 'zoneId' | 'timeZone' | 'papers'>,
  input: StopInput,
  { idea, stop }: Previous = {},
): Promise<{ plan?: string | undefined; idea?: string | undefined; undo: Undo }> {
  const { day } = input;
  if (day === undefined) {
    const { latitude, longitude, address } = input.details ?? stop?.payload.itineraryV1 ?? {};
    const payload = compact({
      name: input.title.trim(),
      kind: input.kind,
      notes: ideaNotes(input.place, input.notes),
      location:
        latitude !== undefined && longitude !== undefined
          ? { lat: latitude, lng: longitude }
          : undefined,
      address,
      planV1: planned(input, { ...(idea && { idea }), ...(stop && { stop }) }),
    });
    if (idea) {
      const unset = (['notes', 'planV1'] as const).filter(
        (key) => idea.payload[key] !== undefined && payload[key] === undefined,
      );
      await store.write(trip.zoneId, [
        { kind: 'update', id: idea.id, patch: json(payload), unset },
      ]);
      return { undo: putBack(store, trip.zoneId, idea, payload) };
    }
    const [added] = await store.write(trip.zoneId, [
      { kind: 'create', type: 'tupa.place', payload: json(payload) },
      ...(stop ? [{ kind: 'remove' as const, id: stop.id }] : []),
    ]);
    return { idea: added, undo: await become(store, trip, added, stop) };
  }
  // Put on a day without a form, an idea brings along what it kept.
  const kept = idea && !input.details ? plannedOf(idea) : undefined;
  if (kept) {
    const { time, endTime, kind: _, place, notes, ...details } = kept;
    const same = input.notes === idea?.payload.notes;
    input = {
      ...input,
      time: input.time ?? time,
      endTime: input.endTime ?? (input.time ? undefined : endTime),
      place: input.place ?? place,
      notes: same ? notes : input.notes,
      details: details as Partial<StopDetails>,
    };
  }
  // An idea may know where it is. That still holds while it has its name and no other place.
  const { location, address, name } = idea?.payload ?? {};
  const known =
    location && !input.place?.trim() && name?.trim() === input.title.trim()
      ? { latitude: location.lat, longitude: location.lng, address }
      : {};
  const details = { ...known, ...compact(input.details ?? {}) } as typeof input.details;
  const payload = stopPayload({ ...input, day, details }, trip.timeZone, stop);
  if (stop) {
    const unset = (['end', 'anytime'] as const).filter(
      (key) => stop.payload[key] !== undefined && payload[key] === undefined,
    );
    await store.write(trip.zoneId, [{ kind: 'update', id: stop.id, patch: payload, unset }]);
    return { undo: putBack(store, trip.zoneId, stop, payload) };
  }
  const [added] = await store.write(trip.zoneId, [
    { ...creation(input.kind), payload },
    ...(idea ? [{ kind: 'remove' as const, id: idea.id }] : []),
  ]);
  return { plan: added, undo: await become(store, trip, added, idea) };
}

/** What just took the place of an idea or a plan gets its papers. Returns how to take it all back. */
async function become(
  store: RecordStore,
  trip: Pick<TripView, 'zoneId' | 'papers'>,
  added: string | undefined,
  before: { id: string } | undefined,
): Promise<Undo> {
  const papers = before && added ? papersOf(trip, before.id) : [];
  if (papers.length) await store.write(trip.zoneId, handOver(papers, added!));
  return async () => {
    await takeOut(store, trip.zoneId, added, before)();
    if (papers.length) await store.write(trip.zoneId, handOver(papers, before!.id));
  };
}

export type Undo = () => Promise<unknown>;
/** Gives a record back what it held before `after` was written over it. */
const putBack =
  (
    store: RecordStore,
    zoneId: string,
    { id, payload }: { id: string; payload: object },
    after: object,
  ): Undo =>
  () =>
    store.write(zoneId, [
      {
        kind: 'update',
        id,
        patch: json(payload),
        unset: Object.keys(after).filter((key) => !(key in payload)),
      },
    ]);
/** Removes what was just added, and brings back what it took the place of. */
const takeOut =
  (store: RecordStore, zoneId: string, added: string | undefined, before?: { id: string }): Undo =>
  () =>
    store.write(zoneId, [
      ...(before ? [{ kind: 'restore' as const, id: before.id }] : []),
      ...(added ? [{ kind: 'remove' as const, id: added }] : []),
    ]);

export interface PurchaseInput {
  title: string;
  minor: number;
  currency: string;
  day: string;
  payer: string;
  sharedBy: string[];
  /** What some of them share, when it is not the same for all. */
  own?: Record<string, number | undefined> | undefined;
}

function purchasePayload(input: PurchaseInput, before?: PurchaseRecord): Payload {
  const known = before?.payload.purchase;
  const sameTotal = known?.totalMinor === input.minor;
  // Another app may have given the unit that is left over to someone else.
  const sameShares =
    sameTotal &&
    !input.own &&
    !isUneven(known.shares) &&
    known.shares.length === input.sharedBy.length &&
    known.shares.every((share) => input.sharedBy.includes(share.participant));
  const purchase = compact({
    title: input.title.trim(),
    day: input.day,
    currency: input.currency,
    totalMinor: input.minor,
    // The form knows one person who paid. Another app may know several.
    ...(sameTotal && known.payers ? { payers: known.payers } : { payer: input.payer }),
    shares: sameShares ? known.shares : splitShares(input.minor, input.sharedBy, input.own).shares,
  });
  return { purchase };
}
/** The write that adds an expense, for adding many at once. */
export const newPurchase = (input: PurchaseInput) => ({
  kind: 'create' as const,
  type: 'tupa.purchase',
  payload: purchasePayload(input),
});

export async function savePurchase(
  store: RecordStore,
  zoneId: string,
  input: PurchaseInput,
  before?: PurchaseRecord,
): Promise<Undo> {
  const [added] = await store.write(zoneId, [
    before
      ? { kind: 'update', id: before.id, patch: purchasePayload(input, before) }
      : newPurchase(input),
  ]);
  return before ? putBack(store, zoneId, before, {}) : takeOut(store, zoneId, added);
}
/** Returns how to take it from the list again. */
export async function addTask(store: RecordStore, zoneId: string, title: string) {
  const [added] = await store.write(zoneId, [
    { kind: 'create', type: 'tupa.task', payload: { title } },
  ]);
  return takeOut(store, zoneId, added);
}

/** How someone takes over the look of their account: its photo, or else its face. */
export function wear(
  known: PersonRecord | undefined,
  { face, photo }: { face: string; photo?: Blob | undefined },
) {
  const gone = photo ? 'emoji' : 'assetId';
  return {
    patch: photo ? {} : { emoji: face },
    ...(known?.payload[gone] ? { unset: [gone] } : {}),
    ...(photo ? { file: photo } : {}),
  };
}

/** Record a transfer that has already happened. */
export async function settle(store: RecordStore, zoneId: string, transfer: Transfer, day: string) {
  const payments = transfer.repayments.map((repayment) => ({ ...repayment, day }));
  const ids = await store.write(
    zoneId,
    payments.map((repayment) => ({
      kind: 'create',
      type: 'tupa.repayment',
      payload: { repayment },
    })),
  );
  return ids.map((id, index) => ({ id, repayment: payments[index]! }));
}

/** Money that did not move after all. A payment is never deleted, so each gets its reversal. */
export async function takeBack(
  store: RecordStore,
  zoneId: string,
  payments: readonly { id: string; repayment: Repayment }[],
  day: string,
) {
  await store.write(
    zoneId,
    payments.map(({ id, repayment }) => ({
      kind: 'create',
      type: 'tupa.repaymentReversal',
      // It cannot be earlier than what it takes back.
      payload: {
        reversal: { ...repayment, repaymentId: id, day: day < repayment.day ? repayment.day : day },
      },
    })),
  );
}
