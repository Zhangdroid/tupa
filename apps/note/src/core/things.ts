import { personalRecords } from '@tupa/app-web/records';
import type { CloudRecord } from '@tupa/schemas';
import type { TripDestination } from '@tupa/schemas/trip';
import type { WorldPhoto } from '@tupa/schemas/world';
import type { IconName } from '@tupa/controls';
import { matches } from './search';
import type { Ref } from './refs';

export const tripType = 'tupa.trip';
export const photoType = 'tupa.photo';

/** What people call a record, and the icon beside its name. */
const kinds = {
  trip: ['suitcase', 'trip'],
  photo: ['photo', 'photo'],
  video: ['film', 'video'],
  audio: ['music', 'audio'],
  document: ['receipt', 'document file'],
  note: ['notebook', 'note'],
  book: ['books', 'book'],
  bookmark: ['spark', 'bookmark'],
  plan: ['calendar', 'event booking'],
  task: ['check', 'task'],
  reminder: ['clock', 'reminder'],
  place: ['pin', 'place'],
  person: ['person', 'person contact'],
  organization: ['key', 'organization'],
  expense: ['coin', 'expense purchase'],
  email: ['letter', 'email'],
  workout: ['kettlebell', 'workout'],
  collection: ['list', 'collection'],
} as const satisfies Record<string, readonly [IconName, string]>;
export type Kind = keyof typeof kinds | 'other';

const kindOf = new Map<string, Kind>(
  Object.entries(kinds).flatMap(([kind, [, names]]) =>
    names.split(' ').map((name): [string, Kind] => [`tupa.${name}`, kind as Kind]),
  ),
);
export const describe = (type: string): { kind: Kind; icon: IconName } => {
  const kind = kindOf.get(type) ?? 'other';
  return { kind, icon: kind === 'other' ? 'parcel' : kinds[kind][0] };
};
/** What lies in the zone of the person and is worth a card. Trips come from zones of their own. */
export const thingTypes: readonly string[] = personalRecords.note.types;

export type Fact =
  | { day: string; to?: string }
  | { time: string; zone?: string }
  | { amount: number; currency: string }
  | { minutes: number }
  | { words: string };

export interface Thing extends Ref {
  kind: Kind;
  icon: IconName;
  /** Empty when nobody gave it a name. */
  title: string;
  facts: Fact[];
  record: CloudRecord;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/;
/** Such as IMG_2034.HEIC, which says nothing about the picture. */
const isFileName = (name: string) => /\.[a-z0-9]{2,5}$/i.test(name);
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const words = (...values: unknown[]): Fact[] =>
  values
    .map(text)
    .filter(Boolean)
    .map((words) => ({ words }));

function titleOf(kind: Kind, payload: CloudRecord['payload']) {
  const names = ['title', 'name', 'subject', 'label'];
  const inner = Object.values(payload).map(fields);
  for (const values of [payload, ...inner])
    for (const name of names) {
      const title = text(values[name]);
      if (title && !(kind === 'photo' && isFileName(title))) return title;
    }
  return text(payload.content).split('\n')[0]!.slice(0, 80);
}

/** The few facts that tell one thing from another of its kind. */
function factsOf(kind: Kind, payload: CloudRecord['payload'], title: string): Fact[] {
  if (kind === 'trip') {
    const { from, to, places } = tripFrom(payload);
    const names = places.map(({ name }) => name).filter((name) => !title.includes(name));
    return [...(from ? [{ day: from, to }] : []), ...words(names.join(', '))];
  }
  if (kind === 'photo' || kind === 'video') {
    const day = (text(payload.takenAt) || text(payload.occurredAt)).slice(0, 10);
    return day ? [{ day }] : [];
  }
  if (kind === 'plan') {
    const { timeZone, place } = fields(payload.itineraryV1);
    const time = text(payload.start);
    return [
      ...(time ? [{ time, ...(text(timeZone) && { zone: text(timeZone) }) }] : []),
      ...words(place ?? payload.place),
    ];
  }
  if (kind === 'task' || kind === 'reminder') {
    const due = text(payload.due);
    return !due ? [] : [due.length > 10 ? { time: due } : { day: due }];
  }
  if (kind === 'book') return words(payload.author);
  if (kind === 'bookmark') return words(host(text(payload.url)));
  if (kind === 'email') return words(payload.from);
  if (kind === 'expense') {
    const { amount, currency } = payload;
    return typeof amount === 'number' && /^[A-Z]{3}$/.test(text(currency))
      ? [{ amount, currency: text(currency) }]
      : [];
  }
  if (kind === 'workout')
    return typeof payload.duration === 'number'
      ? [{ minutes: Math.round(payload.duration / 60) }]
      : [];
  if (kind === 'place') return words(payload.address ?? payload.note);
  if (kind === 'person' || kind === 'organization') return words(payload.email ?? payload.note);
  if (kind !== 'other') return [];
  // An app that this one has never heard of.
  return words(
    ...Object.values(payload)
      .map(text)
      .filter((value) => value !== title && value.length <= 60 && !uuid.test(value))
      .slice(0, 2),
  );
}

const read = new WeakMap<CloudRecord, Thing>();
export function readThing(record: CloudRecord): Thing {
  const known = read.get(record);
  if (known) return known;
  const { type, zoneId, id, payload } = record;
  const { kind, icon } = describe(type);
  const title = titleOf(kind, payload);
  const thing = {
    type,
    zoneId,
    id,
    kind,
    icon,
    title,
    record,
    facts: factsOf(kind, payload, title),
  };
  read.set(record, thing);
  return thing;
}

/** What can be put into a note, the last one added first. A nameless photo is one too. */
export const findThings = (
  things: readonly Thing[],
  q: string,
  /** Its kind and facts, as the language of this person writes them. */
  wordsOf: (thing: Thing) => string[] = () => [],
) =>
  things
    .filter((thing) => {
      if (!q.trim()) return true;
      const facts = thing.facts.map((fact) => ('words' in fact ? fact.words : ''));
      return matches(q.trim(), thing.title, ...facts, ...wordsOf(thing));
    })
    .sort((a, b) => (a.record.createdAt < b.record.createdAt ? 1 : -1));

export interface Trip extends Ref {
  title: string;
  from: string;
  to: string;
  /** Of the place. The days of a trip change when they change there. */
  timeZone: string | undefined;
  places: TripDestination[];
  scene: string | undefined;
  /** The picture from a photo service. An own one is in `assetId`. */
  photo: WorldPhoto | undefined;
  assetId: string | undefined;
  color: string | undefined;
}
function tripFrom(payload: CloudRecord['payload']) {
  const { startDay, endDay, destinations, destination, timeZone } = fields(payload.tripV1);
  const from = text(startDay);
  const places = Array.isArray(destinations) ? (destinations as TripDestination[]) : [];
  return {
    from,
    to: text(endDay) || from,
    timeZone: text(timeZone) || undefined,
    places: places.length || !text(destination) ? places : [{ name: text(destination) }],
  };
}
export function readTrip({ type, zoneId, id, payload }: CloudRecord): Trip {
  return {
    ...{ type, zoneId, id, title: text(payload.title), ...tripFrom(payload) },
    scene: text(payload.scene) || undefined,
    photo: text(fields(payload.photo).url) ? (payload.photo as unknown as WorldPhoto) : undefined,
    assetId: payload.cover ? text(payload.assetId) || undefined : undefined,
    color: text(fields(payload.cover).color) || undefined,
  };
}
export const readTrips = (records: readonly CloudRecord[]) =>
  records.filter(({ type }) => type === tripType).map(readTrip);
