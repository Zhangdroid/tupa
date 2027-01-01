import { type IdeaRecord, kindOf, type Stop, type TripView } from './model';

/** Flights and trains lie between places, so they need no place of their own. */
const between = (stop: Stop) =>
  ['flight', 'train', 'transport'].includes(kindOf(stop.record.payload.itineraryV1.kind));

/**
 * What to look for when a plan belongs on a map and has no position. An assistant, a link and
 * someone in a hurry leave it out. A title is a name of a place only sometimes, so it has to match
 * what is found.
 */
export function spotOf(stop: Stop) {
  const { title, itineraryV1 } = stop.record.payload;
  const { place, address, latitude } = itineraryV1;
  if (latitude !== undefined || between(stop)) return undefined;
  return { id: stop.record.id, name: place ?? title, address, loose: !place };
}
/** The same for an idea, which may be anything, such as "Try a public bath". */
export function spotOfIdea({ id, payload }: IdeaRecord) {
  const { name, address, location, planV1 } = payload;
  if (location) return undefined;
  return { id, name: planV1?.place ?? name, address, loose: !planV1?.place };
}
export const unplaced = (trip: TripView) =>
  trip.days.flatMap(({ stops }) => stops).flatMap((stop) => spotOf(stop) ?? []);
