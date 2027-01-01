import { eveningClock, scheduleAllowance, scheduleGap, walkingMinutes } from '@tupa/app-web/time';
import type { IdeaRecord, Stop, TripView } from './model';
import { kindOf } from './model';
import { localClock, today } from './time';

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
    const from = endOf(before);
    const gap = scheduleGap(startOf(stop) - from, kind === 'flight', kind === 'stay');
    return { free: gap.free, from, clash: gap.clash ? before : undefined };
  });
}

/** When the free evening of a day begins, such as '18:00'. Not every day has one. */
export function freeEvening(timed: readonly Stop[], day: string, timeZone: string, now: number) {
  let last: Stop | undefined;
  for (const stop of timed) if (!last || endOf(stop) >= endOf(last)) last = stop;
  if (!last) return undefined;
  const { itineraryV1, end } = last.record.payload;
  const kind = kindOf(itineraryV1.kind);
  const allowance = scheduleAllowance(
    kind === 'flight' || kind === 'train',
    kind === 'stay',
    !!end,
  );
  if (allowance < 0) return undefined;
  const over = new Date(endOf(last) + allowance * 60_000);
  const present = new Date(now);
  const current = today(timeZone, present);
  if (current > day || today(timeZone, over) !== day) return undefined;
  return eveningClock(
    localClock(over.toISOString(), timeZone),
    current === day ? localClock(present.toISOString(), timeZone) : undefined,
  );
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

const journeys = new Set(['flight', 'train', 'transport']);
/** The plan that someone comes from: the one before on that day, or where they slept. */
export function cameFrom(trip: TripView, stop: Stop): Stop | undefined {
  if (stop.record.payload.anytime) return undefined;
  const { day, stops = [] } = trip.days.find((one) => one.day === stop.day) ?? {};
  const before = stops
    .filter((one) => !one.record.payload.anytime && startOf(one) < startOf(stop))
    .at(-1);
  // After a train or a taxi someone is anywhere.
  if (before)
    return journeys.has(kindOf(before.record.payload.itineraryV1.kind)) ? undefined : before;
  return trip.days
    .flatMap((one) => one.stops)
    .find(
      (one) =>
        kindOf(one.record.payload.itineraryV1.kind) === 'stay' &&
        one.day < day! &&
        (one.endDay ?? '') >= day!,
    );
}

export const onFoot = walkingMinutes;
