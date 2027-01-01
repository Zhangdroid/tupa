import type { CloudRecord, Payload } from '@tupa/schemas';
import type { RecordStore, Write } from '@tupa/app-web/records';
import type { Place } from '@tupa/app-web/world';
import { addDays, today } from '@tupa/app-web/time';
import english from '../../shared/samples.en.json';
import places from '../../shared/places.json';
import { writeBirthday } from './actions';
import { lunarOf, writeDay, type Yearly } from './calendar';
import {
  lineType,
  linkType,
  mentions,
  noteType,
  personType,
  photoType,
  travelerType,
  tripType,
} from './model';

/** Days count from today, so somebody always has a birthday soon. */
interface Sample {
  name: string;
  relationship: string;
  in?: number;
  /** How old they will be. Missing where nobody knows the year. */
  age?: number;
  lunar?: boolean;
  remembered?: boolean;
  emoji: string;
  phone?: string;
  email?: string;
  livesIn?: string;
  /** A star stands before what is pinned. */
  know?: string[];
  gifts?: string[];
  /** What they got, and how many days ago. */
  given?: [string, number][];
  /** So many photos of the person who looks at the examples show them. */
  photos?: number;
}
interface SampleTrip {
  title: string;
  place: string;
  country: string;
  people: string[];
}
interface Samples {
  people: Sample[];
  days: { people: string[]; text: string; in: number; years: number }[];
  trip: SampleTrip & { next: SampleTrip };
  note: { title: string; text: string };
}
const other: Record<string, () => Promise<{ default: unknown }>> = {
  'zh-Hans': () => import('../../shared/samples.zh-Hans.json'),
  'zh-Hant': () => import('../../shared/samples.zh-Hans.json'),
};
const samplesIn = async (locale: string) =>
  ((await other[locale]?.())?.default ?? english) as unknown as Samples;

const yearly = (now: string, left: number, years?: number, lunar = false): Yearly => {
  const day = addDays(now, left);
  const [year, month, date] = lunar
    ? [lunarOf(day).year, lunarOf(day).month, lunarOf(day).day]
    : (day.split('-').map(Number) as [number, number, number]);
  return { month, day: date, ...(years && { year: year - years }), ...(lunar && { lunar }) };
};
const placeOf = (name: string, locale: string) => {
  const { zh, detail, ...place } = (
    places as unknown as Record<string, Place & { zh: string; detail: [string, string] }>
  )[name]!;
  const isChinese = locale.startsWith('zh');
  return { ...place, name: isChinese ? zh : name, detail: detail[isChinese ? 1 : 0] };
};

/** Adds examples around today. They are marked, so that they can be taken out again. */
export async function addSamples(store: RecordStore, locale: string, now = new Date()) {
  const { people, days, note } = await samplesIn(locale);
  const day = today(undefined, now);
  const { records, home } = store.getSnapshot();
  const sample = true;
  // Whoever is there already gets the lines, and no double.
  const known = new Map(
    records
      .filter(({ type, zoneId }) => type === personType && zoneId === home)
      .map(({ id, payload }) => [payload.name as string, id]),
  );
  const fresh = people.filter(({ name }) => !known.has(name));
  const made = await store.write(
    home!,
    fresh.map((one): Write => {
      const { name, relationship, emoji, phone, email, remembered, livesIn } = one;
      const birthday = one.in === undefined ? undefined : yearly(day, one.in, one.age, one.lunar);
      const payload: Payload = {
        ...{ name, relationship, emoji, sample },
        ...writeBirthday(birthday),
        ...(phone && { phone }),
        ...(email && { email }),
        ...(remembered && { remembered }),
        ...(livesIn && { livesIn: placeOf(livesIn, locale) as unknown as Payload }),
      };
      return { kind: 'create', type: personType, payload };
    }),
  );
  fresh.forEach(({ name }, at) => known.set(name, made[at]!));

  const line = (payload: Payload): Write => ({
    ...{ kind: 'create', type: lineType },
    payload: { ...payload, sample },
  });
  const pictures = records.filter(({ type, zoneId }) => type === photoType && zoneId === home);
  await store.write(home!, [
    ...people.flatMap(({ name, know = [], gifts = [], given = [], photos = 0 }, at) => {
      const id = known.get(name)!;
      const personIds = [id];
      return [
        // The last one written stands first, so they go in from the end.
        ...know
          .toReversed()
          .map((text) =>
            text.startsWith('*')
              ? line({ kind: 'know', text: text.slice(1), personIds, first: true })
              : line({ kind: 'know', text, personIds }),
          ),
        ...given
          .toReversed()
          .map(([text, ago]) => line({ kind: 'gift', text, personIds, given: addDays(day, -ago) })),
        ...gifts.toReversed().map((text) => line({ kind: 'gift', text, personIds })),
        ...pictures.slice(at * 2, at * 2 + photos).map((photo: CloudRecord): Write => ({
          ...{ kind: 'create', type: linkType },
          payload: { from: photo.id, to: id, kind: mentions, origin: 'manual', sample },
        })),
      ];
    }),
    ...days.map(({ people, text, in: left, years }) =>
      line({
        ...{ kind: 'day', text, personIds: people.map((name) => known.get(name)!) },
        day: writeDay(yearly(day, left, years)),
      }),
    ),
    {
      ...{ kind: 'create', type: noteType },
      payload: {
        ...{ title: note.title, sample },
        content: note.text.replace(/@(\p{L}+)/u, (_, name: string) =>
          known.has(name) ? `[${name}](tupa:${personType}/${home!}/${known.get(name)!})` : name,
        ),
      },
    },
  ]);
}

/** Two trips, as Trip would keep them, for someone who looks without an account. */
export async function addSampleTrip(store: RecordStore, locale: string) {
  const { trip } = await samplesIn(locale);
  const add = async ({ title, place, country, people }: SampleTrip, left: number) => {
    const from = addDays(today(), left);
    const details = {
      ...{ startDay: from, endDay: addDays(from, 6) },
      destinations: [
        { name: place, country, ...(country === 'PT' && { latitude: 38.72, longitude: -9.13 }) },
      ],
    };
    const scene = country === 'JP' ? 'tower' : 'bridge';
    await store.createZone(
      'Trip',
      { type: tripType, payload: { title, scene, sample: true, tripV1: details } },
      people.map((name) => ({ type: travelerType, payload: { name } })),
    );
  };
  await add(trip, -200);
  await add(trip.next, 38);
}

const samplesOf = (store: RecordStore) => {
  const { records, home } = store.getSnapshot();
  return records.filter(({ zoneId, payload }) => zoneId === home && payload.sample === true);
};
/** Only the examples of this app. Those of the others belong to them. */
const isOwn = ({ type, payload }: CloudRecord) =>
  type === personType ||
  type === lineType ||
  type === linkType ||
  (type === noteType &&
    typeof payload.content === 'string' &&
    payload.content.includes(`tupa:${personType}/`));
export const hasSamples = (store: RecordStore) => samplesOf(store).some(isOwn);

export async function removeSamples(store: RecordStore) {
  const some = samplesOf(store).filter(isOwn);
  // The links first, because they need both ends.
  some.sort((a, b) => Number(b.type === linkType) - Number(a.type === linkType));
  await store.write(
    store.getSnapshot().home!,
    some.map(({ id }) => ({ kind: 'remove', id })),
  );
}
