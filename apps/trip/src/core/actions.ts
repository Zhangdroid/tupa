import type { Payload } from '@tupa/schemas';
import { contributions, equalShares, type Repayment } from '@tupa/schemas/finance';
import type { ItineraryDetails, TripCover, TripDetails } from '@tupa/schemas/trip';
import type { RecordStore } from '@tupa/app-web/records';
import type { IdeaRecord, PurchaseRecord, StopKind, StopRecord, TripView } from './model';
import type { WorldPhoto } from '@tupa/schemas/world';
import type { Transfer } from './money';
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

/**
 * Edit the trip itself. Moving the start moves every plan with it, because people shift a whole
 * trip far more often than they shorten its beginning.
 */
export async function updateTrip(
  store: RecordStore,
  trip: TripView,
  input: Pick<TripInput, 'title' | 'details' | 'scene' | 'photo' | 'own'> & {
    /** The own picture that the trip already has stays. */
    keepOwn?: boolean;
  },
  { movePlans = true } = {},
) {
  const details = compact({ ...trip.details, ...input.details });
  const from = trip.details.startDay;
  const shift = movePlans && from && details.startDay ? daysBetween(from, details.startDay) : 0;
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
    ...(shift
      ? trip.days.flatMap(({ stops }) =>
          stops.map(({ record }) => ({
            kind: 'update' as const,
            id: record.id,
            patch: shiftStop(record, shift),
          })),
        )
      : []),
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

/** Save a plan or an idea. Giving an idea a day turns it into a plan, and the other way round. */
/** What a sentence said, on this day. A stay has the usual hours and one night unless it said more. */
export function stopInput(draft: StopDraft, day: string | undefined): StopInput {
  const { title, kind, time, endTime, nights, place, number, price, people, status } = draft;
  const stays = kind === 'stay' && day !== undefined;
  return {
    title,
    kind,
    day,
    time: time ?? (stays ? '15:00' : undefined),
    endTime: endTime ?? (stays ? '11:00' : undefined),
    endDay: stays ? addDays(day, nights ?? 1) : undefined,
    place,
    details: { number, price, people, status },
  };
}

/** Returns the id of a new plan. */
export async function saveStop(
  store: RecordStore,
  trip: Pick<TripView, 'zoneId' | 'timeZone'>,
  input: StopInput,
  { idea, stop }: Previous = {},
) {
  const { day } = input;
  if (day === undefined) {
    const { latitude, longitude, address } = input.details ?? stop?.payload.itineraryV1 ?? {};
    const payload = compact({
      name: input.title.trim(),
      kind: input.kind,
      notes: [input.place, input.notes].filter(Boolean).join('\n'),
      location:
        latitude !== undefined && longitude !== undefined
          ? { lat: latitude, lng: longitude }
          : undefined,
      address,
    });
    await store.write(
      trip.zoneId,
      idea
        ? [
            {
              kind: 'update',
              id: idea.id,
              patch: payload,
              ...(payload.notes || !idea.payload.notes ? {} : { unset: ['notes'] }),
            },
          ]
        : [
            { kind: 'create', type: 'tupa.place', payload },
            ...(stop ? [{ kind: 'remove' as const, id: stop.id }] : []),
          ],
    );
    return;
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
    return;
  }
  const [added] = await store.write(trip.zoneId, [
    { ...creation(input.kind), payload },
    ...(idea ? [{ kind: 'remove' as const, id: idea.id }] : []),
  ]);
  return added;
}

export interface PurchaseInput {
  title: string;
  minor: number;
  currency: string;
  day: string;
  payer: string;
  sharedBy: string[];
}

function purchasePayload(input: PurchaseInput, before?: PurchaseRecord): Payload {
  const known = before?.payload.purchase;
  // The form offers equal shares only. Another app may have split it differently, so keep its split
  // unless something that affects it changed.
  const sameSplit =
    known?.totalMinor === input.minor &&
    (known.payers || known.payer === input.payer) &&
    known.shares.length === input.sharedBy.length &&
    known.shares.every((share) => input.sharedBy.includes(share.participant));
  const purchase = compact({
    title: input.title.trim(),
    day: input.day,
    currency: input.currency,
    totalMinor: input.minor,
    ...(sameSplit
      ? { payer: known.payer, payers: known.payers, shares: known.shares }
      : { payer: input.payer, shares: equalShares(input.minor, input.sharedBy) }),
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
) {
  await store.write(zoneId, [
    before
      ? { kind: 'update', id: before.id, patch: purchasePayload(input, before) }
      : newPurchase(input),
  ]);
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
