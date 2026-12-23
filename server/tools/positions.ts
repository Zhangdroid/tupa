import type { TripDestination } from '@tupa/schemas/trip';
import { mayBeIn } from './countries';

export interface Position {
  latitude?: number | undefined;
  longitude?: number | undefined;
}
/** What a map, the weather and the local time need to know about each place of a trip. */
export interface Spot {
  /** Finds it again: `d1` is the first destination. */
  ref: string;
  title: string;
  day?: string | undefined;
  kind: string;
  destination?: TripDestination;
  details: Position & { address?: string | undefined; place?: string | undefined };
}
export interface Gap {
  ref: string;
  title: string;
  day?: string | undefined;
  missing?: string[];
  /** Why its position cannot be right. */
  wrong?: string;
}

type Point = { latitude: number; longitude: number };
const pointOf = ({ latitude, longitude }: Position) =>
  latitude === undefined || longitude === undefined ? undefined : { latitude, longitude };

function kilometres(a: Point, b: Point) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const [north, east] = [
    radians(b.latitude - a.latitude) / 2,
    radians(b.longitude - a.longitude) / 2,
  ];
  const h =
    Math.sin(north) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(east) ** 2;
  return 12_742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** The sun and the clock agree to about three hours everywhere, also in the far west of China. */
function fitsClock(timeZone: string, { longitude }: Point) {
  const name = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(Date.UTC(2026, 0, 1)))
    .find(({ type }) => type === 'timeZoneName')!.value;
  const [, sign = '+', hours = '0', minutes = '0'] = /GMT(?:([+-])(\d+):(\d+))?/.exec(name) ?? [];
  const sun = (Number(hours) + Number(minutes) / 60) * 15 * (sign === '-' ? -1 : 1);
  const apart = Math.abs(sun - longitude) % 360;
  return Math.min(apart, 360 - apart) <= 48;
}

const journeys = new Set(['flight', 'train', 'transport']);
/** Farther away than this is another trip. */
const reach = 400;

/** Which places lack something that their app shows, and which positions cannot be right. */
export function findGaps(spots: readonly Spot[], known: readonly TripDestination[] = []): Gap[] {
  const destinations = [...known, ...spots.flatMap((spot) => spot.destination ?? [])];
  /** A destination without a position still has a country. */
  const near = (point: Point) =>
    destinations.some((one) => {
      const center = pointOf(one);
      if (center) return kilometres(center, point) <= reach;
      return !one.country || mayBeIn(one.country, point.latitude, point.longitude);
    });
  const keyOf = ({ latitude, longitude }: Point) => `${latitude},${longitude}`;
  const centers = new Set(destinations.map((one) => keyOf(one as Point)));
  const same = new Map<string, { names: Set<string>; addresses: Set<string> }>();
  for (const { destination, title, details } of spots) {
    const point = pointOf(details);
    if (!point || destination) continue;
    const { names, addresses } = same.get(keyOf(point)) ?? {
      names: new Set<string>(),
      addresses: new Set<string>(),
    };
    names.add((details.place ?? title).toLowerCase());
    if (details.address) addresses.add(details.address.toLowerCase());
    same.set(keyOf(point), { names, addresses });
  }
  /** A hotel and its restaurant share a position. Two addresses, or three places, do not. */
  const shared = (point: Point) => {
    const { names, addresses } = same.get(keyOf(point))!;
    return names.size > 2 || (names.size > 1 && addresses.size > 1);
  };

  return spots.flatMap(({ ref, title, day, kind, destination, details }): Gap[] => {
    const source = destination ?? details;
    const point = pointOf(source);
    const missing: string[] = [];
    if (destination && !destination.country) missing.push('country');
    if (destination && !destination.timeZone) missing.push('timeZone');
    if ((kind === 'stay' || kind === 'meal') && !details.address) missing.push('address');
    if (!point) missing.push('latitude', 'longitude');
    let wrong: string | undefined;
    if (point) {
      const country = destination?.country;
      const timeZone = destination?.timeZone;
      if (!point.latitude && !point.longitude) wrong = 'This position is in the open sea.';
      else if (country && !mayBeIn(country, point.latitude, point.longitude))
        wrong = `This position is not in ${country}.`;
      else if (timeZone && !fitsClock(timeZone, point))
        wrong = `This position is far from ${timeZone}.`;
      else if (!destination && !journeys.has(kind) && destinations.length && !near(point))
        wrong = 'This position is far from every destination.';
      else if (!destination && !journeys.has(kind) && centers.has(keyOf(point)))
        wrong = 'This is the position of the city. Give the one of this place.';
      else if (!destination && shared(point))
        wrong = 'Several places have exactly this position. Give the one of this place.';
    }
    if (!missing.length && !wrong) return [];
    return [
      {
        ref,
        title,
        ...(day ? { day } : {}),
        ...(missing.length ? { missing } : {}),
        ...(wrong ? { wrong } : {}),
      },
    ];
  });
}
