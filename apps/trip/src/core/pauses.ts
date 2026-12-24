import type { IdeaRecord, Stop, TripView } from './model';
import { kindOf } from './model';
import { localClock, today } from './time';

const MINUTE = 60_000;
/** Whoever flies is at the airport this long before, so that time is not free. */
const AIRPORT = 120;
/** A plan that ends later leaves no evening. */
const [EVENING, LATE, OVER] = ['18:00', '18:30', '20:00'];

const startOf = ({ record }: Stop) => Date.parse(record.payload.start);
/** Nobody waits for a hotel to end. */
const endOf = (stop: Stop) =>
  kindOf(stop.record.payload.itineraryV1.kind) === 'stay'
    ? startOf(stop)
    : Date.parse(stop.record.payload.end ?? stop.record.payload.start);

export interface Pause {
  /** Minutes that someone can use. */
  free: number;
  /** When the plans before it are over. */
  from: number;
  /** A plan that is still on. */
  clash: Stop | undefined;
}

/** What lies between each plan and all of those before it. A long plan can outlast the next one. */
export function pauses(timed: readonly Stop[]): (Pause | undefined)[] {
  let last: Stop | undefined;
  return timed.map((stop) => {
    const before = last;
    if (!before || endOf(stop) >= endOf(before)) last = stop;
    if (!before) return undefined;
    const kind = kindOf(stop.record.payload.itineraryV1.kind);
    const minutes = Math.round((startOf(stop) - endOf(before)) / MINUTE);
    return {
      free: minutes - (kind === 'flight' ? AIRPORT : 0),
      from: endOf(before),
      clash: minutes < 0 && kind !== 'stay' ? before : undefined,
    };
  });
}

/** When the free evening of a day begins, such as '18:00'. Not every day has one. */
export function freeEvening(timed: readonly Stop[], day: string, timeZone: string, now: number) {
  const last = [...timed].sort((a, b) => endOf(a) - endOf(b)).at(-1);
  if (!last) return undefined;
  const { itineraryV1, end } = last.record.payload;
  const kind = kindOf(itineraryV1.kind);
  if (kind === 'flight' || kind === 'train') return undefined;
  // Without an end, a plan may well take two hours.
  const over = endOf(last) + (end || kind === 'stay' ? 0 : 120 * MINUTE);
  if (today(timeZone, new Date(over)) !== day) return undefined;
  if (localClock(new Date(over).toISOString(), timeZone) > LATE) return undefined;
  const present = new Date(now).toISOString();
  if (today(timeZone, new Date(now)) !== day) return EVENING;
  const clock = localClock(present, timeZone);
  if (clock >= OVER) return undefined;
  if (clock <= EVENING) return EVENING;
  // The next half hour.
  const half = new Date(Math.ceil(now / (30 * MINUTE)) * 30 * MINUTE);
  return localClock(half.toISOString(), timeZone);
}

const far = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180));

/**
 * What could fill this free time: the ideas near the plan before it come first, then the others in
 * their order. Only for a free stretch or an empty day, because otherwise nobody asked.
 */
export function ideasFor(
  trip: TripView,
  day: string | undefined,
  time: string | undefined,
): IdeaRecord[] {
  const stops = trip.days.find((one) => one.day === day)?.stops ?? [];
  if (!day || (!time && stops.length)) return [];
  const place = stops
    .filter(({ record: { payload } }) => {
      const { latitude, timeZone } = payload.itineraryV1;
      return (
        latitude !== undefined && !payload.anytime && localClock(payload.start, timeZone) <= time!
      );
    })
    .at(-1)?.record.payload.itineraryV1;
  const here = place && { lat: place.latitude!, lng: place.longitude! };
  const away = ({ payload: { location } }: IdeaRecord) =>
    here && location ? far(here, location) : Infinity;
  return trip.ideas
    .map((idea) => ({ idea, away: away(idea) }))
    .sort((a, b) => (a.away === b.away ? 0 : a.away - b.away))
    .slice(0, 4)
    .map(({ idea }) => idea);
}
