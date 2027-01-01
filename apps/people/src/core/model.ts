import type { AppDeclarationInput } from '@tupa/schemas/apps';
import type { CloudRecord } from '@tupa/schemas';
import type { WorldPhoto } from '@tupa/schemas/world';
import { noteType, readNote, type Note } from '@tupa/app-web/notes';
import type { Place } from '@tupa/app-web/world';
import declared from '../../shared/types.json';
import { nextTime, parseDay, type Occurrence, type Yearly } from './calendar';

/** People are the same records that `/data` shows and an assistant finds. */
export const personType = 'tupa.person';
/** A line about someone: something to know, a gift idea, or a day. */
export const lineType = 'app.people.line';
export const photoType = 'tupa.photo';
export const linkType = 'tupa.relation';
export const taskType = 'tupa.task';
export const tripType = 'tupa.trip';
export const travelerType = 'tupa.participant';
export { noteType };
export const types = declared as NonNullable<AppDeclarationInput['types']>;
/** Whoever is in a photo is mentioned by it, as by any other record. */
export const mentions = 'tupa.entity.v1.mentions';

export interface Person {
  id: string;
  name: string;
  /** Other names, such as the one that a trip uses. */
  aliases: string[];
  /** What they are to the reader, in the reader's words. */
  relationship: string;
  emoji?: string | undefined;
  /** An animal that nobody else here is, for someone without a face of their own. */
  face: string;
  assetId?: string | undefined;
  zoneId: string;
  birthday?: Yearly | undefined;
  /** The day of birth in the calendar that everyone knows, where the year is known. */
  born?: string | undefined;
  livesIn?: Place | undefined;
  phone: string;
  email: string;
  /** Someone who has died. Their day stays, without an age. */
  remembered: boolean;
  /** Something that another app or an assistant wrote about them. */
  note: string;
  /** Trips on which another person has the same name. */
  notTrips: string[];
  /** Tells the animals and colors of two people apart. */
  index: number;
  record: CloudRecord;
}

export type LineKind = 'know' | 'gift' | 'day';
export interface Line {
  id: string;
  kind: LineKind;
  people: string[];
  text: string;
  /** Stands before the others. */
  first: boolean;
  /** For a gift that they have, the day they got it. */
  given?: string | undefined;
  day?: Yearly | undefined;
  record: CloudRecord;
}
export interface Trip {
  id: string;
  zoneId: string;
  title: string;
  from: string;
  to: string;
  places: Place[];
  /** The people in it, without the reader. */
  names: { name: string; emoji?: string | undefined }[];
  scene?: string | undefined;
  photo?: WorldPhoto | undefined;
  assetId?: string | undefined;
}
export interface Photo {
  id: string;
  zoneId: string;
  assetId: string;
  title: string;
  /** When it was taken, or kept. */
  order: string;
  people: { link: string; person: string }[];
}
export interface Library {
  people: Person[];
  byId: ReadonlyMap<string, Person>;
  lines: Line[];
  trips: Trip[];
  photos: Photo[];
  notes: Note[];
  /** What this app has put on the list of To-do. */
  tasks: CloudRecord[];
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const texts = (value: unknown) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/** The lunar day wins, because that is the one the family keeps. */
export function birthdayOf({ birthday, lunarBirthday }: CloudRecord['payload']) {
  const born = parseDay(birthday);
  const birth = born?.year ? text(birthday).slice(0, 10) : undefined;
  return { birthday: parseDay(lunarBirthday, true) ?? born, born: birth };
}

const animals = ['🐳', '🐨', '🐥', '🐼', '🦉', '🐢', '🐰', '🦊', '🐻', '🐧', '🦁', '🐸'];
function readPerson(record: CloudRecord, index: number): Person {
  const { id, zoneId, payload } = record;
  const place = fields(payload.livesIn);
  return {
    ...{ id, zoneId, index, record, ...birthdayOf(payload) },
    name: text(payload.name),
    aliases: texts(fields(payload.entityV1).aliases),
    relationship: text(payload.relationship),
    face: '',
    emoji: text(payload.emoji) || undefined,
    assetId: text(payload.assetId) || undefined,
    livesIn: text(place.name) ? (place as unknown as Place) : undefined,
    phone: text(payload.phone),
    email: text(payload.email),
    remembered: payload.remembered === true,
    note: text(payload.note),
    notTrips: texts(payload.notTrips),
  };
}

function readLine(record: CloudRecord): Line {
  const { id, payload } = record;
  const kind = (['know', 'gift', 'day'] as const).find((one) => one === payload.kind) ?? 'know';
  return {
    ...{ id, kind, record },
    people: texts(payload.personIds),
    text: text(payload.text),
    first: payload.first === true,
    given: text(payload.given) || undefined,
    day: parseDay(payload.day, payload.lunar === true),
  };
}

/** What Trip writes for the person who uses it. The name stays when the language changes. */
const selves = new Set(['Me', '我', '自分', '나', 'Moi', 'Ich', 'Yo']);
export interface Reader {
  id?: string | undefined;
  name?: string | undefined;
}

function readTrip(
  { id, zoneId, payload }: CloudRecord,
  travelers: readonly CloudRecord[],
  isOwn: boolean,
  me: Reader,
): Trip {
  const { startDay, endDay, destinations, destination } = fields(payload.tripV1);
  const from = text(startDay);
  const inOrder = travelers.toSorted(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  const linked = me.id && inOrder.find(({ payload }) => payload.member === me.id);
  const own =
    linked ||
    inOrder.find(({ payload }) => selves.has(text(payload.name)) || payload.name === me.name) ||
    // The first one made the trip.
    (isOwn ? inOrder[0] : undefined);
  return {
    ...{ id, zoneId, from, title: text(payload.title), to: text(endDay) || from },
    places: Array.isArray(destinations)
      ? (destinations as Place[])
      : text(destination)
        ? [{ name: text(destination) }]
        : [],
    names: inOrder
      .filter((one) => one !== own)
      .map(({ payload }) => ({
        name: text(payload.name),
        emoji: text(payload.emoji) || undefined,
      })),
    scene: text(payload.scene) || undefined,
    photo: text(fields(payload.photo).url) ? (payload.photo as unknown as WorldPhoto) : undefined,
    assetId: payload.cover ? text(payload.assetId) || undefined : undefined,
  };
}

export function readLibrary(
  records: readonly CloudRecord[],
  zones: Readonly<Record<string, unknown>> = {},
  me: Reader = {},
): Library {
  const of = Map.groupBy(records, ({ type }) => type);
  const people = (of.get(personType) ?? [])
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map(readPerson);
  const taken = new Set(people.map(({ emoji }) => emoji));
  for (const person of people) {
    const free = animals.filter((one) => !taken.has(one));
    person.face = free[0] ?? animals[person.index % animals.length]!;
    if (!person.emoji) taken.add(person.face);
  }
  const byId = new Map(people.map((person) => [person.id, person]));
  const links = new Map<string, { link: string; person: string }[]>();
  for (const { id, payload } of of.get(linkType) ?? [])
    if (payload.kind === mentions && byId.has(text(payload.to)))
      links.set(text(payload.from), [
        ...(links.get(text(payload.from)) ?? []),
        { link: id, person: text(payload.to) },
      ]);
  const travelers = Map.groupBy(of.get(travelerType) ?? [], ({ zoneId }) => zoneId);
  return {
    ...{ people, byId },
    // The lines of someone who was deleted elsewhere have nobody left.
    lines: (of.get(lineType) ?? [])
      .map(readLine)
      .filter((line) => line.people.some((id) => byId.has(id))),
    trips: (of.get(tripType) ?? [])
      .filter(({ payload }) => !fields(payload.tripV1).archived)
      .map((trip) => readTrip(trip, travelers.get(trip.zoneId) ?? [], !zones[trip.zoneId], me))
      .sort((a, b) => (b.from || '9').localeCompare(a.from || '9')),
    photos: (of.get(photoType) ?? [])
      .flatMap(({ id, zoneId, payload, createdAt }) => {
        const assetId = text(payload.assetId);
        if (!assetId) return [];
        const order = text(payload.takenAt) || text(payload.occurredAt) || createdAt;
        return [
          {
            ...{ id, zoneId, assetId, order },
            title: text(payload.title),
            people: links.get(id) ?? [],
          },
        ];
      })
      .sort((a, b) => b.order.localeCompare(a.order)),
    notes: (of.get(noteType) ?? []).map(readNote),
    tasks: (of.get(taskType) ?? []).filter(({ payload }) => byId.has(text(payload.personId))),
  };
}

const fold = (name: string) =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();
const firstName = (name: string) => (/\s/.test(name) ? fold(name).split(' ')[0]! : '');

/**
 * Whom a name in a trip means: the one who is called so, or else the only one with that first name.
 * Of two with one name it is neither.
 */
export function whoIs(name: string, people: readonly Person[]): Person | undefined {
  const key = fold(name);
  if (!key) return undefined;
  const only = (some: Person[]) => (some.length === 1 ? some[0] : undefined);
  const exact = people.filter((one) => [one.name, ...one.aliases].some((own) => fold(own) === key));
  if (exact.length) return only(exact);
  return only(
    people.filter(
      ({ name }) => firstName(name) === key || (firstName(key) && fold(name) === firstName(key)),
    ),
  );
}

export const photosOf = ({ photos }: Library, { id }: Person) =>
  photos.filter(({ people }) => people.some((one) => one.person === id));
export const notesAbout = ({ notes }: Library, person: Person) =>
  notes.filter(({ refs }) => refs.some(({ type, id }) => type === personType && id === person.id));
export const tripsWith = ({ people, trips }: Library, person: Person) =>
  trips.filter(
    ({ id, names }) =>
      !person.notTrips.includes(id) &&
      names.some(({ name }) => whoIs(name, people)?.id === person.id),
  );
/** Those on trips who are not here yet, the ones of the last trip first. */
export function newFaces({ people, trips }: Library, quiet: ReadonlySet<string> = new Set()) {
  const still = new Set([...quiet].map(fold));
  const found = new Map<string, { name: string; emoji?: string | undefined; trip: string }>();
  for (const { names, title } of trips)
    for (const { name, emoji } of names) {
      const key = fold(name);
      const isKnown = people.some((one) =>
        [one.name, ...one.aliases].some((own) => fold(own) === key || firstName(own) === key),
      );
      if (key && !isKnown && !still.has(key) && !found.has(key))
        found.set(key, { name, emoji, trip: title });
    }
  return [...found.values()];
}

/** A day of one or more people: a birthday, or another day of the year. */
export interface Coming extends Occurrence {
  key: string;
  people: Person[];
  /** Missing for a birthday. */
  line?: Line;
  yearly: Yearly;
}
/** Every day that is to come within a year, the next one first. */
export function comingDays({ people, byId, lines }: Library, now: string): Coming[] {
  const birthdays = people.flatMap((person): Coming[] => {
    const { birthday, remembered } = person;
    if (!birthday) return [];
    const { years, ...next } = nextTime(birthday, now);
    return [
      {
        ...next,
        ...(!remembered && years && { years }),
        ...{ key: person.id, people: [person], yearly: birthday },
      },
    ];
  });
  const others = lines.flatMap((line): Coming[] => {
    if (line.kind !== 'day' || !line.day) return [];
    const some = line.people.flatMap((id) => byId.get(id) ?? []);
    return [{ ...nextTime(line.day, now), key: line.id, people: some, line, yearly: line.day }];
  });
  return [...birthdays, ...others].sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      Number(Boolean(a.line)) - Number(Boolean(b.line)) ||
      a.key.localeCompare(b.key),
  );
}
/** Whether nobody it belongs to is alive. Such a day has its line, and never leads. */
export const isQuiet = ({ people }: Coming) => people.every(({ remembered }) => remembered);
/** What the first screen leads with: the next day, and whoever shares it. */
export function leading(days: readonly Coming[]) {
  const first = days.find((one) => !isQuiet(one));
  return first ? days.filter((one) => one.day === first.day && !isQuiet(one)) : [];
}
/** From here on a day is near, and its window has light. */
export const soon = 30;

/** What is pinned, then the last one written. */
export const inOrder = (a: Line, b: Line) =>
  Number(b.first) - Number(a.first) ||
  b.record.createdAt.localeCompare(a.record.createdAt) ||
  b.id.localeCompare(a.id);
export const linesOf = ({ lines }: Library, person: Person, kind: LineKind) =>
  lines.filter((line) => line.kind === kind && line.people.includes(person.id)).sort(inOrder);

/** Finds someone by their name, a word about them or a place. */
export function findPeople(library: Library, q: string) {
  const words = fold(q).split(' ').filter(Boolean);
  return library.people.filter((person) => {
    const { name, aliases, relationship, livesIn, note, id } = person;
    const own = library.lines.filter(({ people }) => people.includes(id)).map(({ text }) => text);
    const all = fold(
      [name, ...aliases, relationship, livesIn?.name, livesIn?.detail, note, ...own].join(' '),
    );
    return words.every((word) => all.includes(word));
  });
}

/** Kilometers between two places. */
export function apart(a: Place, b: Place) {
  if (a.latitude === undefined || b.latitude === undefined) return Infinity;
  const rad = Math.PI / 180;
  const [x, y] = [a.latitude * rad, b.latitude * rad];
  const s =
    Math.sin((y - x) / 2) ** 2 +
    Math.cos(x) * Math.cos(y) * Math.sin(((b.longitude! - a.longitude!) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(s));
}
/** A trip that is still to come and leads to where they live. */
export const visitTo = ({ trips }: Library, { livesIn, remembered }: Person, now: string) =>
  livesIn && !remembered
    ? trips
        .filter(
          ({ from, to, places }) =>
            from && to >= now && places.some((one) => apart(one, livesIn) < 60),
        )
        .at(-1)
    : undefined;
