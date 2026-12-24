import type { InventoryZone } from '@tupa/schemas/inventory';
import { expect, test } from 'vite-plus/test';
import { tripAhead } from './glance';

const trip = (title: string, tripV1: object, deleted = false) =>
  ({
    header: { type: 'tupa.trip', deleted, payload: { title, tripV1 } },
  }) as unknown as InventoryZone;
const ahead = (...zones: InventoryZone[]) => tripAhead(zones, () => '2027-04-06');

test('the trip that a person is on comes before the next one', () => {
  const now = trip('Kyoto', { startDay: '2027-04-05', endDay: '2027-04-07' });
  const next = trip('Lisbon', { startDay: '2027-04-07' });
  const later = trip('Oslo', { startDay: '2027-06-01' });
  expect(ahead(later, next, now)).toEqual({ title: 'Kyoto', day: 2, of: 3 });
  expect(ahead(later, next)).toEqual({ title: 'Lisbon', days: 1 });
});

test('a trip that is over, put away, deleted or without dates says nothing', () => {
  expect(
    ahead(
      trip('Over', { startDay: '2027-04-01', endDay: '2027-04-05' }),
      trip('Away', { startDay: '2027-05-01', archived: true }),
      trip('Deleted', { startDay: '2027-05-01' }, true),
      trip('Someday', {}),
      { header: null } as InventoryZone,
    ),
  ).toBeUndefined();
});

test('the last day still counts as the trip', () => {
  expect(ahead(trip('Kyoto', { startDay: '2027-04-04', endDay: '2027-04-06' }))).toMatchObject({
    day: 3,
    of: 3,
  });
});
