/*
 * Links that an assistant makes, such as `https://tupa.one/i#3.<data>`. The data is JSON, compressed
 * with raw DEFLATE and written as base64url. It stands behind the `#`, so no server ever sees it.
 *
 * Links stay valid: version 1 called added plans `bookings`, 2 and 3 have the shape below. A link is
 * from outside, so every field is read on its own. A fact that makes no sense is left out, and the
 * rest still arrives.
 */
import { weightedShares } from '@tupa/schemas/finance';
import type { TripDestination } from '@tupa/schemas/trip';
import type { RecordStore, Write } from '@tupa/app-web/records';
import {
  createTrip,
  newPurchase,
  newStop,
  type Dates,
  type StopDetails,
  type StopInput,
} from './actions';
import { kindOf as kindFrom, type Stop, type StopKind, type TripView } from './model';
import { fractionDigits, splitShares } from './money';
import { guessPlace, isCurrency, isZone } from './places';
import { addDays, daysBetween, deviceZone, localClock, today, toInstant } from './time';

const VERSION = 3;
const MAX_LENGTH = 200_000;
const MAX_BYTES = 1_000_000;
/** The longest text that a title or a name may be. */
const LABEL = 300;

export type LinkProblem = 'damaged' | 'large' | 'newer';
export class LinkError extends Error {
  constructor(readonly problem: LinkProblem) {
    super(problem);
  }
}

export interface LinkExpense {
  title: string;
  minor: number;
  currency: string;
  day: string | undefined;
  payer: string | undefined;
  /** Nobody named means everyone. `weight` is a part of the whole. */
  shares: { name: string; weight: number }[];
}
/** Which trip it is for, as far as the assistant knew. */
export interface LinkHint {
  title: string | undefined;
  start: string | undefined;
  end: string | undefined;
}
export type LinkContent =
  | {
      type: 'trip';
      title: string;
      destination: string | undefined;
      /** Every place of the trip, in a copy of one. An assistant names only the first. */
      destinations: TripDestination[];
      start: string | undefined;
      end: string | undefined;
      timeZone: string;
      currency: string | undefined;
      people: string[];
      stops: StopInput[];
    }
  | { type: 'add'; hint: LinkHint; stops: StopInput[] }
  | { type: 'expenses'; hint: LinkHint; expenses: LinkExpense[] };

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const fields = (value: unknown): Fields => (isFields(value) ? value : {});
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : []);
const text = (value: unknown, longest = LABEL) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, longest) : undefined;
const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const dayOf = (value: unknown) => {
  const found = text(value)?.slice(0, 10);
  return found && /^\d{4}-\d{2}-\d{2}$/.test(found) && Date.parse(found) ? found : undefined;
};
const clockOf = (value: unknown) =>
  /(?:^|T)((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(text(value) ?? '')?.[1];
const zoneOf = (value: unknown) => {
  const found = text(value);
  return found && isZone(found) ? found : undefined;
};
const currencyOf = (value: unknown) => {
  const found = text(value)?.toUpperCase();
  return found && isCurrency(found) ? found : undefined;
};
const priceOf = (value: unknown) => {
  const { amount, currency } = fields(value);
  const [units, code] = [number(amount), currencyOf(currency)];
  if (units === undefined || units < 0 || !code) return undefined;
  return { minor: Math.round(units * 10 ** fractionDigits(code)), currency: code };
};

function placeOf(item: Fields): TripDestination[] {
  const name = text(item['name']);
  if (!name) return [];
  const [detail, country] = [text(item['detail']), text(item['country'])];
  const [timeZone, currency] = [zoneOf(item['timeZone']), currencyOf(item['currency'])];
  const [latitude, longitude] = [number(item['latitude']), number(item['longitude'])];
  const located =
    latitude !== undefined &&
    longitude !== undefined &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  return [
    {
      name,
      ...(detail ? { detail } : {}),
      ...(country && /^[A-Z]{2}$/.test(country) ? { country } : {}),
      ...(timeZone ? { timeZone } : {}),
      ...(currency ? { currency } : {}),
      ...(located ? { latitude, longitude } : {}),
    },
  ];
}

const kinds: Record<string, StopKind> = {
  flight: 'flight',
  lodging: 'stay',
  restaurant: 'meal',
  activity: 'activity',
  transport: 'transport',
};
const kindOf = (item: Fields): StopKind => {
  const kind = kinds[text(item['kind']) ?? ''] ?? 'activity';
  const words = `${text(item['title'])} ${text(item['carrier'])}`;
  const byRail = /\b(train|rail|shinkansen|tgv|eurostar)\b|新干线|高铁|火车|列车/i.test(words);
  return kind === 'transport' && (item['mode'] === 'train' || byRail) ? 'train' : kind;
};
/** When a part of the day begins, for a plan that names no time. */
const parts: Record<string, string> = {
  morning: '09:00',
  afternoon: '14:00',
  evening: '19:00',
  night: '21:00',
};

function stop(item: Fields, on: string | undefined, zone: string | undefined): StopInput[] {
  const title = text(item['title']);
  if (!title) return [];
  const kind = kindOf(item);
  const day = dayOf(item['start']) ?? on;
  const time = clockOf(item['start']) ?? parts[text(item['timeOfDay']) ?? ''];
  const [startZone, endZone] = [zoneOf(item['startTz']) ?? zone, zoneOf(item['endTz'])];
  let endTime = clockOf(item['end']);
  let endDay = dayOf(item['end']);
  const minutes = number(item['durationMinutes']);
  if (day && time && !endTime && !endDay && minutes && minutes > 0) {
    const here = startZone ?? 'UTC';
    const end = new Date(Date.parse(toInstant(day, time, here)) + minutes * 60_000).toISOString();
    endTime = localClock(end, here);
    endDay = today(here, new Date(end));
  }
  // A stay that names no hours is still a stay from day to day.
  const isStay = kind === 'stay' && day && endDay && endDay > day;
  if (day && endDay && endDay < day) endDay = undefined;
  const [place, from, to] = [fields(item['place']), fields(item['from']), fields(item['to'])];
  const label = (one: Fields) => text(one['code']) ?? text(one['name']) ?? text(one['address']);
  const way = [label(from), label(to)].filter(Boolean).join(' → ');
  const link = text(item['url'], 2048);
  const status = text(item['status']);
  const [latitude, longitude] = [number(place['lat']), number(place['lng'])];
  const located =
    latitude !== undefined &&
    longitude !== undefined &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  const details: Partial<StopDetails> = {
    address: text(place['address']),
    ...(located ? { latitude, longitude } : {}),
    status:
      status === 'booked' || status === 'maybe'
        ? status
        : !status && item['confirmation']
          ? 'booked'
          : undefined,
    confirmation: text(item['confirmation']),
    link: link && /^https?:\/\//.test(link) && URL.canParse(link) ? link : undefined,
    number: text(item['number']),
    seat: text(item['seat']),
    carrier: text(item['carrier']),
    provider: text(item['provider']),
    room: text(item['room']),
    price: priceOf(item['price']),
    ...(startZone ? { timeZone: startZone } : {}),
    ...(endZone && endZone !== startZone ? { endTimeZone: endZone } : {}),
  };
  return [
    {
      title,
      kind,
      day,
      time: time ?? (isStay ? '15:00' : undefined),
      endTime: endTime ?? (isStay ? '11:00' : undefined),
      endDay,
      place: way || text(place['name']) || text(place['address']),
      notes: text(item['notes'], 8000),
      details,
    },
  ];
}

function expense(item: Fields): LinkExpense[] {
  const price = priceOf(item);
  const title = text(item['title']) ?? text(item['merchant']);
  if (!price?.minor || !title) return [];
  const split = list(item['split']).flatMap((one) => {
    const name = text(one['name'], 80);
    return name ? [{ name, share: number(one['share']), amount: number(one['amount']) }] : [];
  });
  const exact = split.length > 0 && split.every(({ amount }) => amount !== undefined);
  return [
    {
      title,
      ...price,
      day: dayOf(item['date']),
      payer: text(item['paidBy'], 80),
      shares: split.map(({ name, share, amount }) => ({
        name,
        // Whole numbers, as the shares are worked out without fractions.
        weight: Math.max(0, Math.round((exact ? amount! : (share ?? 1)) * 1000)),
      })),
    },
  ];
}

export function readContent(data: unknown): LinkContent {
  const all = fields(data);
  const trip = fields(all['trip']);
  const [start, end] = [dayOf(trip['start']), dayOf(trip['end'])];
  if (all['type'] === 'trip') {
    const title = text(trip['title']);
    if (!title) throw new LinkError('damaged');
    const destination = text(trip['destination']);
    const place = guessPlace(destination ?? title);
    const timeZone = zoneOf(trip['tz']) ?? place?.timeZone ?? deviceZone();
    return {
      type: 'trip',
      title,
      destination,
      destinations: list(trip['destinations']).flatMap(placeOf).slice(0, 40),
      start,
      end: start && end && end >= start ? end : start,
      timeZone,
      currency: currencyOf(trip['currency']) ?? place?.currency,
      people: list(trip['travelers']).flatMap(({ name }) => text(name, 80) ?? []),
      stops: [
        ...list(trip['days']).flatMap((on) =>
          list(on['items']).flatMap((item) => stop(item, dayOf(on['date']), timeZone)),
        ),
        ...list(trip['ideas']).flatMap((item) =>
          stop({ ...item, start: undefined }, undefined, timeZone),
        ),
      ],
    };
  }
  const hint = { title: text(trip['title']), start, end };
  if (all['type'] === 'expenses') {
    const expenses = list(all['expenses']).flatMap(expense);
    if (expenses.length) return { type: 'expenses', hint, expenses };
  } else if (all['type'] === 'add' || all['type'] === 'bookings') {
    const stops = list(all['items'] ?? all['bookings']).flatMap((item) =>
      stop(item, undefined, undefined),
    );
    if (stops.length) return { type: 'add', hint, stops };
  }
  throw new LinkError('damaged');
}

const words: Record<StopKind, object> = {
  flight: { kind: 'flight' },
  stay: { kind: 'lodging' },
  meal: { kind: 'restaurant' },
  activity: { kind: 'activity' },
  train: { kind: 'transport', mode: 'train' },
  transport: { kind: 'transport', mode: 'other' },
};
/** Leaves out what is not known, and cuts what the first Trip would refuse. */
const cut = (value: string | undefined, longest: number) =>
  value?.trim().slice(0, longest).trim() || undefined;

function copyStop({ record: { payload }, day }: Stop) {
  const { kind, timeZone, endTimeZone, place, notes, ...details } = payload.itineraryV1;
  const own = kindFrom(kind);
  const moves = own === 'flight' || own === 'train' || own === 'transport';
  const here = { name: cut(place, 200), address: cut(details.address, 300) };
  const located = details.latitude !== undefined && details.longitude !== undefined;
  const [from, to] = moves && place?.includes(' → ') ? place.split(' → ') : [];
  const at = (instant: string, zone: string) =>
    `${today(zone, new Date(instant))}T${localClock(instant, zone)}`;
  return {
    ...words[own],
    title: cut(payload.title, 200) ?? '–',
    start: payload.anytime ? day : at(payload.start, timeZone),
    end: payload.end && at(payload.end, endTimeZone ?? timeZone),
    startTz: timeZone,
    endTz: endTimeZone,
    status: details.status === 'maybe' ? 'maybe' : undefined,
    url: details.link,
    notes: cut(notes, 2000),
    ...(moves
      ? {
          from: from ? { name: cut(from, 200) } : here.name || here.address ? here : undefined,
          to: to && { name: cut(to, 200) },
          number: cut(details.number, 20),
          carrier: cut(details.carrier, 100),
        }
      : {
          place:
            here.name || here.address
              ? {
                  ...here,
                  ...(located ? { lat: details.latitude, lng: details.longitude } : {}),
                }
              : undefined,
        }),
  };
}

/** The plans, ideas and notes of a trip. Costs, the people, seats and booking codes stay out. */
function copyOf(trip: TripView) {
  const { startDay, endDay, currency, destination } = trip.details;
  return {
    type: 'trip',
    trip: {
      title: cut(trip.title, 200) ?? 'Trip',
      destination: cut(destination, 200),
      destinations: trip.destinations,
      start: startDay,
      end: startDay && (endDay ?? startDay),
      tz: trip.timeZone,
      currency,
      days: trip.days
        .filter(({ stops }) => stops.length)
        .map(({ day, stops }) => ({ date: day, items: stops.map(copyStop) })),
      ideas: trip.ideas.map(({ payload }) => ({
        ...words[kindFrom(payload.kind)],
        title: cut(payload.name, 200) ?? '–',
        notes: cut(payload.notes, 2000),
      })),
    },
  };
}

/** A link that gives someone else their own copy of a trip. The whole copy stands in the link. */
export async function copyLink(trip: TripView): Promise<string> {
  const stream = new Blob([JSON.stringify(copyOf(trip))])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  const packed = new Uint8Array(await new Response(stream).arrayBuffer());
  const data = btoa(Array.from(packed, (one) => String.fromCharCode(one)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  if (data.length > MAX_LENGTH - 10) throw new LinkError('large');
  return `https://tupa.one/i#${VERSION}.${data}`;
}

/** Stops as soon as a small link grows into something huge. */
async function inflate(packed: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  for (const reader = stream.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) return json + decoder.decode();
    size += value.length;
    if (size > MAX_BYTES) {
      void reader.cancel();
      throw new LinkError('large');
    }
    json += decoder.decode(value, { stream: true });
  }
}

/** Whether this text is, or ends in, the data of a link. */
export const isLink = (value: string) => /(?:^|#)\d{1,6}\.[\w-]{8,}=*\s*$/.test(value);

/** Reads a whole link or the part behind its `#`. Throws `LinkError`. */
export async function readLink(link: string): Promise<LinkContent> {
  const fragment = link.slice(link.indexOf('#') + 1).trim();
  if (fragment.length > MAX_LENGTH) throw new LinkError('large');
  const [, version, data] = /^(\d{1,6})\.([\w-]+)=*$/.exec(fragment) ?? [];
  if (!data || !Number(version)) throw new LinkError('damaged');
  if (Number(version) > VERSION) throw new LinkError('newer');
  try {
    const packed = atob(data.replaceAll('-', '+').replaceAll('_', '/'));
    const json = await inflate(Uint8Array.from(packed, (one) => one.charCodeAt(0)));
    return readContent(JSON.parse(json));
  } catch (error) {
    throw error instanceof LinkError ? error : new LinkError('damaged');
  }
}

/**
 * The trip that an addition most likely belongs to: the one that the link names, else one on the
 * same dates, else the first, which is the one under way or the next.
 */
export function suggestTrip<Trip extends Pick<TripView, 'title' | 'details'>>(
  trips: readonly Trip[],
  { title, start, end }: LinkHint,
): Trip | undefined {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  return (
    (title && trips.find((trip) => same(trip.title, title))) ||
    (start &&
      trips.find(
        ({ details: { startDay, endDay } }) =>
          startDay && startDay <= (end ?? start) && (endDay ?? startDay) >= start,
      )) ||
    trips[0]
  );
}

/** Makes the trip of a link. `me` is what the list calls the person who uses the app. */
export async function bringTrip(
  store: RecordStore,
  link: Extract<LinkContent, { type: 'trip' }>,
  me: { name: string; known?: string | undefined },
) {
  const place = guessPlace(link.destination ?? link.title);
  const others = link.people.filter(
    (name) => name.toLowerCase() !== me.known?.trim().toLowerCase() && name !== me.name,
  );
  const made = await createTrip(store, {
    title: link.title,
    scene: place?.scene ?? 'arch',
    people: [me.name, ...others],
    details: {
      destination: link.destination,
      ...(link.destinations.length ? { destinations: link.destinations } : {}),
      startDay: link.start,
      endDay: link.end,
      timeZone: link.timeZone,
      currency: link.currency,
    },
  });
  const writes = link.stops.map((one) => write(one, link.timeZone));
  if (writes.length) await store.write(made.zoneId, writes);
  return made;
}

/**
 * What another trip like this one begins with: its plans on the same days of the new trip, its ideas
 * and its list. Without dates, or after the last day, a plan waits as an idea.
 */
export function onceMore(trip: TripView, { startDay, endDay = startDay }: Dates): Write[] {
  const copy = readContent(JSON.parse(JSON.stringify(copyOf(trip))));
  const { startDay: before, endDay: last = before } = trip.details;
  if (copy.type !== 'trip') return [];
  const later = (day: string | undefined) => {
    if (!day || !startDay || !before) return undefined;
    return addDays(startDay, daysBetween(before, day));
  };
  return [
    ...copy.stops.map(({ details, ...stop }) => {
      const day = later(stop.day);
      const wasIn = !!stop.day && stop.day <= last!;
      const leaves = later(stop.endDay);
      const dates =
        day && !(wasIn && day > endDay!)
          ? // Nobody stays longer than the trip.
            { day, endDay: wasIn && leaves && leaves > endDay! ? endDay : leaves }
          : { day: undefined, endDay: undefined };
      // The next flight has a number of its own.
      return write(
        { ...stop, ...dates, details: { ...details, number: undefined } },
        trip.timeZone,
      );
    }),
    ...trip.tasks.map(({ payload: { title } }): Write => ({
      kind: 'create',
      type: 'tupa.task',
      payload: { title },
    })),
  ];
}

function write(input: StopInput, timeZone: string): Write {
  const { day } = input;
  if (!day)
    return {
      kind: 'create',
      type: 'tupa.place',
      payload: {
        name: input.title,
        kind: input.kind,
        notes: [input.place, input.notes].filter(Boolean).join('\n'),
      },
    };
  try {
    const made = newStop({ ...input, day }, timeZone);
    const { start, end } = made.payload as { start: string; end?: string };
    if (!end || Date.parse(end) >= Date.parse(start)) return made;
    return newStop({ ...input, day, endDay: undefined, endTime: undefined }, timeZone);
  } catch {
    // The clocks skip this hour on that day. The plan still belongs there.
    return newStop({ ...input, day, time: undefined, endDay: undefined }, timeZone);
  }
}

/** Adds plans and ideas that the trip does not have yet. Returns how many. */
export async function addStops(store: RecordStore, trip: TripView, stops: readonly StopInput[]) {
  const key = (day: string | undefined, title: string) => `${day ?? ''} ${title.toLowerCase()}`;
  const known = new Set([
    ...trip.days.flatMap(({ day, stops }) =>
      stops.map(({ record }) => key(day, record.payload.title)),
    ),
    ...trip.ideas.map(({ payload }) => key(undefined, payload.name)),
  ]);
  const fresh = stops.filter(({ day, title }) => !known.has(key(day, title)));
  if (fresh.length)
    await store.write(
      trip.zoneId,
      fresh.map((one) => write(one, trip.timeZone)),
    );
  return fresh.length;
}

/** Adds expenses that the trip does not have yet. A name that nobody has joins the trip. */
export async function addExpenses(
  store: RecordStore,
  trip: TripView,
  expenses: readonly LinkExpense[],
  own: string | undefined,
) {
  const day = (one: LinkExpense) => one.day ?? today(trip.timeZone);
  const key = (title: string, minor: number, currency: string, day: string) =>
    [title, minor, currency, day].join(' ');
  const known = new Set(
    trip.purchases.map(({ payload: { purchase } }) =>
      key(purchase.title ?? '', purchase.totalMinor, purchase.currency, purchase.day),
    ),
  );
  const fresh = expenses.filter(
    (one) => !known.has(key(one.title, one.minor, one.currency, day(one))),
  );
  if (!fresh.length) return 0;
  const me = trip.me ?? trip.people[0];
  const people = new Map(trip.people.map(({ id, payload }) => [payload.name.toLowerCase(), id]));
  if (me && own) people.set(own.toLowerCase(), me.id);
  const names = new Set(
    fresh.flatMap((one) => [one.payer ?? [], one.shares.map(({ name }) => name)].flat()),
  );
  const strangers = [...names].filter((name) => !people.has(name.toLowerCase()));
  if (strangers.length) {
    const ids = await store.write(
      trip.zoneId,
      strangers.map((name) => ({ kind: 'create', type: 'tupa.participant', payload: { name } })),
    );
    strangers.forEach((name, index) => people.set(name.toLowerCase(), ids[index]!));
  }
  const everyone = [...new Set(people.values())];
  const idOf = (name: string) => people.get(name.toLowerCase())!;
  await store.write(
    trip.zoneId,
    fresh.map((one) => {
      const weights = new Map<string, number>();
      for (const { name, weight } of one.shares)
        if (weight) weights.set(idOf(name), (weights.get(idOf(name)) ?? 0) + weight);
      const sharedBy = weights.size ? [...weights.keys()] : everyone;
      const purchase = newPurchase({
        title: one.title,
        minor: one.minor,
        currency: one.currency,
        day: day(one),
        payer: one.payer ? idOf(one.payer) : (me?.id ?? everyone[0]!),
        sharedBy,
      });
      const shares = weights.size
        ? weightedShares(
            one.minor,
            [...weights].map(([participant, weight]) => ({ participant, weight })),
          ).filter(({ minor }) => minor > 0)
        : splitShares(one.minor, sharedBy).shares;
      return {
        ...purchase,
        payload: { purchase: { ...(purchase.payload['purchase'] as object), shares } },
      };
    }),
  );
  return fresh.length;
}
