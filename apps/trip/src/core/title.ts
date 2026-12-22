import type { TripDestination } from '@tupa/schemas/trip';
import { today } from './time';

/** What a trip is called when nobody named it: its first destination and the year, "Kyoto 2027". */
export function defaultTitle(
  destinations: readonly Pick<TripDestination, 'name'>[],
  startDay: string | undefined,
  timeZone: string,
  now = new Date(),
) {
  const first = destinations[0]?.name.trim();
  return first ? `${first} ${(startDay ?? today(timeZone, now)).slice(0, 4)}` : '';
}
