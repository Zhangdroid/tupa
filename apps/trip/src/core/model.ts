import type { CloudRecord } from '@tupa/schemas';
import type { Purchase, Repayment, Reversal } from '@tupa/schemas/finance';
import {
  localDay,
  type ItineraryDetails,
  type TripCover,
  type TripDestination,
  type TripDetails,
} from '@tupa/schemas/trip';
import type { WorldPhoto } from '@tupa/schemas/world';
import { guessPlace } from './places';
import { addDays, dayRange, daysBetween, deviceZone, today } from './time';

type Typed<P> = Omit<CloudRecord, 'payload'> & { payload: P };

export const stopKinds = ['activity', 'meal', 'stay', 'flight', 'train', 'transport'] as const;
export type StopKind = (typeof stopKinds)[number];

export type TripRecord = Typed<{
  title: string;
  tripV1?: TripDetails;
  /** The particle picture. It stands in when there is no photo, or no connection to load it. */
  scene?: string;
  photo?: WorldPhoto;
  /** An own picture instead: `assetId` names the file, `cover` says what it is like. */
  assetId?: string;
  cover?: TripCover;
  /** The person chose the drawing, so no photo follows. */
  drawn?: boolean;
  /** One of the examples. */
  sample?: boolean;
}>;
export type StopRecord = Typed<{
  title: string;
  start: string;
  end?: string;
  itineraryV1: ItineraryDetails;
  /** The day is decided and the time is not. `start` then holds noon. */
  anytime?: boolean;
}>;
/** Somewhere to go or something to do without a day yet. */
export type IdeaRecord = Typed<{
  name: string;
  kind?: string;
  notes?: string;
  /** Where it is, when an assistant knew. */
  location?: { lat: number; lng: number };
  address?: string;
  /** What a plan has and the fields above don't, such as a booking. It waits for a day. */
  planV1?: Planned;
}>;
/** A ticket, a boarding pass or a booking that belongs to a plan or an idea. */
export type PaperRecord = Typed<{ title: string; mime?: string; assetId: string; planId: string }>;
export type Planned = Partial<ItineraryDetails> & { time?: string; endTime?: string };
export type PersonRecord = Typed<{
  name: string;
  emoji?: string;
  assetId?: string;
  /** Their account, once they joined through an invitation. */
  member?: string;
}> & {
  /** What to show instead, because someone before them has the same face. */
  face?: string;
};
/** Who reads, and which zones belong to someone else. */
export interface Viewer {
  me?: string | undefined;
  zones?: Readonly<Record<string, { role: 'edit' | 'view'; owner: { name: string } }>> | undefined;
}
/** The animals of `Face` backwards, because those without a face show one of the first. */
const spares = ['🐰', '🐢', '🦉', '🐼', '🐥', '🐨', '🐳', '🦊'];
/**
 * Everyone brings the face of their own account, so two people can come with the same one. The first
 * keeps it and the other gets an animal that nobody has, the same one on every device.
 */
export function apart(people: readonly PersonRecord[]): PersonRecord[] {
  const taken = new Set<string>();
  const spare = () => spares.find((animal) => !taken.has(animal));
  return people.map((person) => {
    const { emoji, assetId } = person.payload;
    if (!emoji || assetId) return person;
    const face = taken.has(emoji) ? spare() : undefined;
    taken.add(face ?? emoji);
    return face ? { ...person, face } : person;
  });
}
/** How someone looks in every app. The ID of a photo is the beginning of the hash of its file. */
export interface AccountLook {
  id: string;
  isChosen: boolean;
  face: string;
}
/** Whether someone looks in the trip as their account does. */
export const wears = ({ payload: { emoji, assetId } }: PersonRecord, { id, face }: AccountLook) =>
  id === face ? emoji === face && !assetId : !!assetId?.startsWith(id);
/**
 * Whether the account of someone looks different since the trip last took it over, which is `seen`.
 * The later change counts, so a face given to them in the trip stays until they change that of their
 * account. When nobody knows what the trip took, only a look that they chose replaces the one here.
 */
export const isBehind = (person: PersonRecord, look: AccountLook, seen: string | undefined) =>
  seen !== look.id && (look.isChosen || seen !== undefined) && !wears(person, look);
/** "Mia, Theo and Ana" are three people. */
export const namesIn = (text: string) =>
  text
    .split(/[,，、;；&＆]|\s(?:and|und|et|y|和|と)\s/iu)
    .map((name) => name.trim())
    .filter(Boolean);
/** "Passport, charger, umbrella" are three things for the list. A single comma can be a sentence. */
export function itemsIn(text: string): string[] {
  const split = (by: RegExp) =>
    text
      .split(by)
      .map((item) => item.trim())
      .filter(Boolean);
  const parts = split(/[、；;\n]|[,，](?!\d)/);
  return parts.length > 2 ? parts : split(/[、；;\n]/);
}
/** What a face needs to know about someone. */
export const faceOf = ({ zoneId, face, payload: { name, emoji, assetId } }: PersonRecord) => ({
  name,
  emoji: face ?? emoji,
  zoneId,
  assetId,
});
export type TaskRecord = Typed<{ title: string; done?: boolean }>;
/** `locked` once a payment for it was recorded. The server then refuses any change to it. */
export type PurchaseRecord = Typed<{ purchase: Purchase }> & { locked: boolean };

export type Phase =
  | { kind: 'undated' }
  | { kind: 'upcoming'; days: number }
  | { kind: 'now'; day: number; of: number }
  | { kind: 'past' };

export interface TripSummary {
  record: TripRecord;
  zoneId: string;
  title: string;
  details: TripDetails;
  timeZone: string;
  destinations: TripDestination[];
  phase: Phase;
  people: PersonRecord[];
  /** The person who uses the app. Missing right after they joined the trip of someone else. */
  me: PersonRecord | undefined;
  /** Who owns the trip, when it is someone else. */
  owner: string | undefined;
  readOnly: boolean;
}

export interface Stop {
  record: StopRecord;
  day: string;
  endDay: string | undefined;
}

export interface TripView extends TripSummary {
  /** Every day of the trip, plus any day outside its dates that has something on it. */
  days: { day: string; stops: Stop[] }[];
  ideas: IdeaRecord[];
  tasks: TaskRecord[];
  papers: PaperRecord[];
  purchases: PurchaseRecord[];
  repayments: (Typed<{ repayment: Repayment }> & { reversed: boolean })[];
  next: Stop | undefined;
}

/**
 * How long people usually stay in a hotel that they add on this day: until the next one, or until
 * they go home. Whoever travels through several places stays one night until they say more.
 */
export function usualNights(
  trip: Pick<TripView, 'details' | 'days' | 'destinations'>,
  day: string,
) {
  const stays = trip.days
    .flatMap(({ stops }) => stops)
    .filter(({ record }) => kindOf(record.payload.itineraryV1.kind) === 'stay');
  const taken = stays.some((stay) => stay.day <= day && (stay.endDay ?? stay.day) > day);
  const last = trip.details.endDay;
  if (taken || trip.destinations.length > 1 || !last) return 1;
  const next = stays.map((stay) => stay.day).filter((other) => other > day);
  return Math.max(1, daysBetween(day, [...next, last].sort()[0]!));
}

/**
 * Nights of the trip without a hotel and not on the way. Only a gap beside other hotels is one:
 * whoever wrote down none may sleep at home or with friends.
 */
export function openNights({ details, days }: Pick<TripView, 'details' | 'days'>) {
  const kindOfStop = ({ record }: Stop) => kindOf(record.payload.itineraryV1.kind);
  const stops = days.flatMap((day) => day.stops);
  if (!details.startDay || !details.endDay) return [];
  if (!stops.some((stop) => kindOfStop(stop) === 'stay')) return [];
  const beds = stops.filter((stop) => !['activity', 'meal'].includes(kindOfStop(stop)));
  return dayRange(details.startDay, details.endDay)
    .slice(0, -1)
    .filter((night) => !beds.some(({ day, endDay }) => day <= night && (endDay ?? day) > night));
}

/** Another place to stay for some of the same nights. Someone who only compares hotels has none. */
export function otherStay(trip: Pick<TripView, 'days'>, day: string, nights: number, own?: string) {
  const until = addDays(day, nights);
  return trip.days
    .flatMap(({ stops }) => stops)
    .find(({ record, day: from, endDay: to = from }) => {
      const { kind, status } = record.payload.itineraryV1;
      const other = record.id !== own && kindOf(kind) === 'stay' && status !== 'maybe';
      return other && from < until && to > day;
    });
}

export const kindOf = (kind: string | undefined): StopKind =>
  stopKinds.find((known) => known === kind) ?? 'activity';

function phaseOf({ startDay, endDay }: TripDetails, now: string): Phase {
  if (!startDay) return { kind: 'undated' };
  const last = endDay ?? startDay;
  if (now < startDay) return { kind: 'upcoming', days: daysBetween(now, startDay) };
  if (now > last) return { kind: 'past' };
  return { kind: 'now', day: daysBetween(startDay, now) + 1, of: daysBetween(startDay, last) + 1 };
}

const byCreation = (a: CloudRecord, b: CloudRecord) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** Older trips have one destination in words. */
function destinationsOf({ destinations, destination, timeZone }: TripDetails): TripDestination[] {
  if (destinations?.length) return destinations;
  if (!destination) return [];
  const [name, ...detail] = destination.split(/[,，]/).map((part) => part.trim());
  const zone = timeZone ?? guessPlace(destination)?.timeZone;
  return [
    {
      name: name || destination,
      ...(detail.length ? { detail: detail.join(', ') } : {}),
      ...(zone ? { timeZone: zone } : {}),
    },
  ];
}

function summarize(
  record: TripRecord,
  zone: readonly CloudRecord[],
  now: Date,
  viewer: Viewer,
): TripSummary {
  const people = apart(
    zone.filter((r) => r.type === 'tupa.participant').sort(byCreation) as unknown as PersonRecord[],
  );
  const access = viewer.zones?.[record.zoneId];
  const linked = viewer.me && people.find(({ payload }) => payload.member === viewer.me);
  // The first one made the trip.
  const me = linked || (access ? undefined : people[0]);
  const details = record.payload.tripV1 ?? {};
  const timeZone = details.timeZone ?? deviceZone();
  return {
    record,
    destinations: destinationsOf(details),
    zoneId: record.zoneId,
    title: record.payload.title,
    details,
    timeZone,
    phase: phaseOf(details, today(timeZone, now)),
    people,
    me,
    owner: access?.owner.name,
    readOnly: access?.role === 'view',
  };
}

function byZone(records: readonly CloudRecord[]) {
  return Map.groupBy(records, (record) => record.zoneId);
}

/** "Kyoto to Nara" or "PVG → HND" names both ends of a journey, in the title or in the place. */
export function endsOf({ title, itineraryV1: { place } }: StopRecord['payload']) {
  for (const text of [place, title]) {
    const ends = text?.split(/\s*[→➔]\s*|\s+to\s+|\s*(?:到|至|开往|飞往)\s*/) ?? [];
    if (ends.length === 2 && ends[0] && ends[1]) return [ends[0], ends[1]] as const;
  }
  // "To Nara" from a station says as much.
  const to = /^(?:to\s+|去|到|往)(.+)/i.exec(title)?.[1];
  return place && to ? ([place, to] as const) : ([title] as const);
}

const rank = { now: 0, upcoming: 1, undated: 2, past: 3 };

/** Current trip first, then the nearest one ahead, then those without dates, then the most recent. */
export function readTrips(
  records: readonly CloudRecord[],
  now = new Date(),
  viewer: Viewer = {},
): TripSummary[] {
  const zones = byZone(records);
  return records
    .filter((record) => record.type === 'tupa.trip')
    .map((record) =>
      summarize(record as unknown as TripRecord, zones.get(record.zoneId)!, now, viewer),
    )
    .sort((a, b) => {
      if (a.phase.kind !== b.phase.kind) return rank[a.phase.kind] - rank[b.phase.kind];
      const [x, y] = [a.details.startDay ?? '', b.details.startDay ?? ''];
      return (
        (a.phase.kind === 'past' ? y.localeCompare(x) : x.localeCompare(y)) ||
        byCreation(a.record as unknown as CloudRecord, b.record as unknown as CloudRecord)
      );
    });
}

export function readTrip(
  records: readonly CloudRecord[],
  tripId: string,
  now = new Date(),
  viewer: Viewer = {},
): TripView | undefined {
  const header = records.find((record) => record.id === tripId && record.type === 'tupa.trip');
  if (!header) return undefined;
  const zone = records.filter((record) => record.zoneId === header.zoneId);
  const of = <T>(type: string) =>
    zone.filter((record) => record.type === type).sort(byCreation) as unknown as T[];
  const summary = summarize(header as unknown as TripRecord, zone, now, viewer);

  const stops = [...of<StopRecord>('tupa.event'), ...of<StopRecord>('tupa.booking')]
    .filter((record) => record.payload.start && record.payload.itineraryV1)
    .map((record): Stop => {
      const { start, end, itineraryV1 } = record.payload;
      return {
        record,
        day: localDay(start, itineraryV1.timeZone),
        endDay: end ? localDay(end, itineraryV1.endTimeZone ?? itineraryV1.timeZone) : undefined,
      };
    })
    .sort((a, b) => Date.parse(a.record.payload.start) - Date.parse(b.record.payload.start));

  const { startDay, endDay } = summary.details;
  const days = new Set(startDay ? dayRange(startDay, endDay ?? startDay) : []);
  for (const stop of stops) days.add(stop.day);

  const reversed = new Set(
    of<Typed<{ reversal: Reversal }>>('tupa.repaymentReversal').map(
      (record) => record.payload.reversal.repaymentId,
    ),
  );
  const repayments = of<Typed<{ repayment: Repayment }>>('tupa.repayment');
  const settled = new Set(repayments.map((record) => record.payload.repayment.purchaseId));
  return {
    ...summary,
    days: [...days]
      .sort()
      .map((day) => ({ day, stops: stops.filter((stop) => stop.day === day).sort(anytimeLast) })),
    ideas: of('tupa.place'),
    tasks: of('tupa.task'),
    papers: of<PaperRecord>('tupa.file').filter(({ payload }) => payload.planId),
    purchases: of<Typed<{ purchase: Purchase }>>('tupa.purchase')
      .sort((a, b) => b.payload.purchase.day.localeCompare(a.payload.purchase.day))
      .map((record) => ({ ...record, locked: settled.has(record.id) })),
    repayments: repayments.map((record) => ({
      ...record,
      reversed: reversed.has(record.id),
    })),
    // Someone is on a flight until it lands, but does not wait for a hotel to end.
    next: stops.find(({ record: { payload } }) => {
      const until = payload.itineraryV1.kind === 'stay' ? payload.start : payload.end;
      return !payload.anytime && Date.parse(until ?? payload.start) >= now.getTime();
    }),
  };
}

/** The place and the notes of a plan, in the one field that every app shows for an idea. */
export const ideaNotes = (place?: string, notes?: string) =>
  [place?.trim(), notes?.trim()].filter(Boolean).join('\n');

/** Everything that an idea knows for the day it becomes a plan. */
export function plannedOf({ payload }: IdeaRecord): Planned | undefined {
  const { planV1, notes = '' } = payload;
  if (!planV1 || ideaNotes(planV1.place, planV1.notes) === notes) return planV1;
  // An app that doesn't know these fields changed the words, so its words count.
  const { place: _, ...rest } = planV1;
  return { ...rest, notes };
}

/** The expense for the price of a plan, so that nobody adds it twice. */
export function expenseOf(trip: Pick<TripView, 'purchases'>, { record: { payload } }: Stop) {
  const { price } = payload.itineraryV1;
  const name = (title = '') => title.trim().toLowerCase();
  return trip.purchases.find(
    ({ payload: { purchase } }) =>
      price?.minor === purchase.totalMinor &&
      price.currency === purchase.currency &&
      name(purchase.title) === name(payload.title),
  );
}

const anytimeLast = (a: Stop, b: Stop) =>
  Number(a.record.payload.anytime ?? false) - Number(b.record.payload.anytime ?? false);

/** The day to show when a trip opens: today during the trip, otherwise its first day. */
export function openingDay(trip: TripView, now = new Date()) {
  const current = today(trip.timeZone, now);
  return trip.days.find(({ day }) => day === current)?.day ?? trip.days[0]?.day;
}
