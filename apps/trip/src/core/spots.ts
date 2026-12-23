import { kindOf, type Stop, type TripView } from './model';

/** Flights and trains lie between places, so they need no place of their own. */
const between = (stop: Stop) =>
  ['flight', 'train', 'transport'].includes(kindOf(stop.record.payload.itineraryV1.kind));

/**
 * Plans that belong on a map and have no position. An assistant, a link and someone in a hurry
 * leave it out. A title is a name of a place only sometimes, so it has to match what is found.
 */
export function unplaced(trip: TripView) {
  return trip.days
    .flatMap(({ stops }) => stops)
    .flatMap((stop) => {
      const { title, itineraryV1 } = stop.record.payload;
      const { place, address, latitude } = itineraryV1;
      if (latitude !== undefined || between(stop)) return [];
      return [{ id: stop.record.id, name: place ?? title, address, loose: !place }];
    });
}
