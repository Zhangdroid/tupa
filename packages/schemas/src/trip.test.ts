import { expect, it } from 'vite-plus/test';
import { validate, type Payload } from './index';
import { localDay, type ItineraryDetails, type TripDetails } from './trip';

it('renders departure and arrival in their own calendar zones regardless of the device', () => {
  const tripV1: TripDetails = { timeZone: 'Asia/Tokyo', currency: 'JPY', budgetMinor: 1000 };
  const itineraryV1: ItineraryDetails = {
    kind: 'flight',
    timeZone: 'Asia/Tokyo',
    endTimeZone: 'America/Los_Angeles',
  };
  const trip: Payload = { title: 'Pacific', tripV1 };
  const flight: Payload = {
    title: 'West coast',
    itineraryV1,
    start: '2027-03-12T15:30:00Z',
    end: '2027-03-13T02:30:00Z',
  };
  validate('tupa.trip', trip);
  validate('tupa.booking', flight);
  expect(localDay('2027-03-12T15:30:00Z', itineraryV1.timeZone)).toBe('2027-03-13');
  expect(localDay('2027-03-13T02:30:00Z', itineraryV1.endTimeZone!)).toBe('2027-03-12');
  expect(localDay('2027-03-14T07:30:00Z', 'America/Los_Angeles')).toBe('2027-03-13');
  expect(() => validate('tupa.event', { ...flight, end: '2027-03-12T12:00:00Z' })).toThrow();
});
