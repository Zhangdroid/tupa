import type { CloudRecord, Payload } from '@tupa/schemas';
import type { Place } from '@tupa/app-web/world';
import type { RecordStore, Write } from '@tupa/app-web/records';
import { addDays } from '@tupa/app-web/time';
import { firstDay, nextTime, writeDay, type Yearly } from './calendar';
import {
  lineType,
  linkType,
  mentions,
  personType,
  photoType,
  taskType,
  birthdayOf,
  type Library,
  type Line,
  type LineKind,
  type Person,
  type Photo,
} from './model';

export interface PersonInput {
  name: string;
  relationship?: string;
  birthday?: Yearly | undefined;
  livesIn?: Place | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  aliases?: string[];
  remembered?: boolean;
  emoji?: string | undefined;
  /** A new photo of their face. */
  photo?: Blob | undefined;
  /** Takes the photo away. */
  withoutPhoto?: boolean;
}

export const longest = { name: 120, text: 300 };
const optional = [
  'relationship',
  'birthday',
  'lunarBirthday',
  'livesIn',
  'phone',
  'email',
  'remembered',
  'emoji',
] as const;

/** The day of birth in the calendar that everyone knows, and the lunar day where the family keeps that. */
export function writeBirthday(yearly: Yearly | undefined): Payload {
  if (!yearly) return {};
  if (!yearly.lunar) return { birthday: writeDay(yearly) };
  const { month, day } = yearly;
  const born = firstDay(yearly);
  // Its year is the lunar one, which begins later than the other.
  return {
    lunarBirthday: writeDay(yearly.year ? yearly : { month, day }),
    ...(born && { birthday: born }),
  };
}

function payloadOf(input: PersonInput): Payload {
  const { name, relationship = '', birthday, livesIn, phone = '', email = '', emoji } = input;
  return {
    name: name.trim().slice(0, longest.name),
    ...(relationship.trim() && { relationship: relationship.trim() }),
    ...writeBirthday(birthday),
    ...(livesIn?.name.trim() && {
      livesIn: Object.fromEntries(
        Object.entries(livesIn).filter(([, value]) => value !== undefined),
      ) as Payload,
    }),
    ...(phone.trim() && { phone: phone.trim() }),
    ...(email.trim() && { email: email.trim() }),
    ...(input.remembered && { remembered: true }),
    ...(emoji && { emoji }),
  };
}

const homeOf = (store: RecordStore) => store.getSnapshot().home!;
const recordOf = (store: RecordStore, id: string) =>
  store.getSnapshot().records.find((one) => one.id === id);

export async function addPerson(store: RecordStore, input: PersonInput) {
  const { photo, aliases = [] } = input;
  const [id] = await store.write(homeOf(store), [
    {
      ...{ kind: 'create', type: personType, ...(photo && { file: photo }) },
      payload: { ...payloadOf(input), ...(aliases.length && { entityV1: { aliases } }) },
    },
  ]);
  return id!;
}

export async function changePerson(
  store: RecordStore,
  { id, zoneId, record }: Person,
  input: PersonInput,
) {
  const { photo, aliases, withoutPhoto } = input;
  const next = payloadOf(input);
  const profile = record.payload.entityV1;
  const patch: Payload = {
    ...next,
    // Other apps keep fields in there that this one does not know.
    ...(aliases && {
      entityV1: {
        ...(profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {}),
        aliases,
      },
    }),
  };
  await store.write(zoneId, [
    {
      ...{ kind: 'update', id, patch, ...(photo && { file: photo }) },
      unset: [
        ...optional.filter((field) => !(field in next) && field in record.payload),
        ...(withoutPhoto && !photo ? ['assetId'] : []),
      ],
    },
  ]);
}

/** Says that a name in a trip means this person. */
export async function nameToo(store: RecordStore, person: Person, name: string) {
  const { entityV1 } = person.record.payload;
  const profile =
    entityV1 && typeof entityV1 === 'object' && !Array.isArray(entityV1) ? entityV1 : {};
  const aliases = [...new Set([...person.aliases, name])];
  await store.write(person.zoneId, [
    { kind: 'update', id: person.id, patch: { entityV1: { ...profile, aliases } } },
  ]);
  return () =>
    store.write(person.zoneId, [
      entityV1 === undefined
        ? { kind: 'update', id: person.id, patch: {}, unset: ['entityV1'] }
        : { kind: 'update', id: person.id, patch: { entityV1 } },
    ]);
}

/** Two people of one name: this trip was with the other one. */
export async function leaveTrip(store: RecordStore, person: Person, tripId: string) {
  const before = person.notTrips;
  const write = (notTrips: string[]) =>
    store.write(person.zoneId, [{ kind: 'update', id: person.id, patch: { notTrips } }]);
  await write([...before, tripId]);
  return () => write(before);
}

/** Takes someone out, with the lines that are only about them. Returns how to bring all of it back. */
export async function removePerson(store: RecordStore, { lines, tasks }: Library, person: Person) {
  const { id, zoneId } = person;
  const own = lines.filter(({ people }) => people.every((one) => one === id));
  // The line on the list of To-do would be about nobody.
  const open = tasks.filter(({ payload }) => payload.personId === id && payload.done !== true);
  const gone = [...own.map((line) => line.id), ...open.map((task) => task.id), id];
  await store.write(
    zoneId,
    gone.map((id) => ({ kind: 'remove', id })),
  );
  return () =>
    store.write(
      zoneId,
      gone.toReversed().map((id) => ({ kind: 'restore', id })),
    );
}

export interface LineInput {
  kind: LineKind;
  text: string;
  people: string[];
  first?: boolean;
  given?: string | undefined;
  day?: Yearly | undefined;
}
const linePayload = ({ kind, text, people, first, given, day }: LineInput): Payload => ({
  ...{ kind, text: text.trim().slice(0, longest.text), personIds: people },
  ...(first && kind !== 'day' && { first }),
  ...(given && kind === 'gift' && { given }),
  ...(day && kind === 'day' && { day: writeDay(day), ...(day.lunar && { lunar: true }) }),
});

export const addLine = async (store: RecordStore, input: LineInput) => {
  const [id] = await store.write(homeOf(store), [
    { kind: 'create', type: lineType, payload: linePayload(input) },
  ]);
  return id!;
};
export async function changeLine(store: RecordStore, { id, record }: Line, input: LineInput) {
  const patch = linePayload(input);
  const unset = ['first', 'given', 'day', 'lunar'].filter(
    (field) => !(field in patch) && field in record.payload,
  );
  await store.write(record.zoneId, [{ kind: 'update', id, patch, unset }]);
}
export async function removeLine(store: RecordStore, { id, record }: Line) {
  await store.write(record.zoneId, [{ kind: 'remove', id }]);
  return () => store.write(record.zoneId, [{ kind: 'restore', id }]);
}
export const giveGift = (store: RecordStore, { id, record }: Line, today: string | undefined) =>
  store.write(record.zoneId, [
    today
      ? { kind: 'update', id, patch: { given: today } }
      : { kind: 'update', id, patch: {}, unset: ['given'] },
  ]);

/** Someone needs a week to find a gift, and a birthday tomorrow still needs one today. */
export const giftLead = 7;
export const taskDay = (next: string, now: string) => {
  const day = addDays(next, -giftLead);
  return day < now ? now : day;
};
/** What stands on the list for the next birthday. That of last year is over. */
export const giftTask = (
  { tasks }: Library,
  person: Person,
  next: string,
): CloudRecord | undefined =>
  tasks.find(({ payload }) => payload.personId === person.id && payload.forDay === next);

/** Puts a line on the list of To-do, and says how to take it back. */
export async function remindOf(
  store: RecordStore,
  person: Person,
  { title, next, now }: { title: string; next: string; now: string },
) {
  const [id] = await store.write(homeOf(store), [
    {
      ...{ kind: 'create', type: taskType },
      payload: { title, due: taskDay(next, now), personId: person.id, forDay: next },
    },
  ]);
  return () => store.write(homeOf(store), [{ kind: 'remove', id: id! }]);
}
/** A birthday that was corrected takes its line on the list along. */
export async function moveTasks(
  store: RecordStore,
  { tasks }: Library,
  personId: string,
  now: string,
) {
  const record = recordOf(store, personId);
  const { birthday } = record ? birthdayOf(record.payload) : {};
  const next = birthday && nextTime(birthday, now).day;
  const wrong = tasks.filter(
    ({ payload }) =>
      payload.personId === personId && payload.done !== true && payload.forDay !== next,
  );
  if (!wrong.length) return;
  await store.write(
    homeOf(store),
    wrong.map(({ id }) =>
      next
        ? { kind: 'update', id, patch: { forDay: next, due: taskDay(next, now) } }
        : { kind: 'remove', id },
    ),
  );
}

/** Says who is in these photos, and who no longer is. */
export async function linkPhotos(
  store: RecordStore,
  person: Person,
  photos: readonly Photo[],
  chosen: ReadonlySet<string>,
) {
  const writes = photos.flatMap(({ id, people }): Write[] => {
    const links = people.filter((one) => one.person === person.id);
    if (chosen.has(id) === links.length > 0) return [];
    if (links.length) return links.map(({ link }) => ({ kind: 'remove', id: link }));
    const payload = { from: id, to: person.id, kind: mentions, origin: 'manual' };
    return [{ kind: 'create', type: linkType, payload }];
  });
  if (writes.length) await store.write(person.zoneId, writes);
}

/** A photo from this device, which then lies among all photos, with this person in it. */
export async function addPhoto(
  store: RecordStore,
  person: Person,
  file: File,
  taken: { takenAt?: string; location?: { lat: number; lng: number } },
) {
  const [id] = await store.write(person.zoneId, [
    {
      ...{ kind: 'create', type: photoType, file },
      payload: { ...taken, ...(file.name && { title: file.name }), mime: file.type },
    },
  ]);
  await store.write(person.zoneId, [
    {
      ...{ kind: 'create', type: linkType },
      payload: { from: id!, to: person.id, kind: mentions, origin: 'manual' },
    },
  ]);
  return id!;
}

/** Many at once, from the contacts of a phone. */
export async function addPeople(store: RecordStore, inputs: readonly PersonInput[]) {
  const zoneId = homeOf(store);
  const ids: string[] = [];
  for (let at = 0; at < inputs.length; at += 50)
    ids.push(
      ...(await store.write(
        zoneId,
        inputs.slice(at, at + 50).map((input) => ({
          ...{ kind: 'create', type: personType, payload: payloadOf(input) },
          ...(input.photo && { file: input.photo }),
        })),
      )),
    );
  return () =>
    store.write(
      zoneId,
      ids.map((id) => ({ kind: 'remove', id })),
    );
}
