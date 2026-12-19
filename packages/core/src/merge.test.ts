import { describe, expect, it } from 'vite-plus/test';

import { japanTrip } from './fixtures/japan';
import type { Item, Trip } from './itinerary';
import type { Expense } from './expense';
import { sanDiegoReceipts, sanDiegoTrip } from './fixtures/san-diego';
import { findTripFor, mergeExpenses, mergeItems } from './merge';
import { formatIssues, parseExpenses, parseTrip } from './validate';

function validTrip(input: unknown): Trip {
  const result = parseTrip(input);
  if (!result.ok) throw new Error(formatIssues(result.issues));
  return result.value;
}

const japan = validTrip(japanTrip);

const plan = validTrip({
  title: 'Lisbon',
  start: '2027-05-01',
  end: '2027-05-03',
  days: [
    {
      date: '2027-05-01',
      items: [
        { kind: 'flight', title: 'Fly to Lisbon', start: '08:00', to: { code: 'LIS' } },
        { kind: 'activity', title: 'Lunch in Alfama' },
        { kind: 'activity', title: 'Sunset at Miradouro', start: '19:30' },
      ],
    },
    { date: '2027-05-02', items: [{ kind: 'activity', title: 'Sintra day trip' }] },
  ],
});

describe('mergeItems', () => {
  it('replaces a planned flight with the booked one, matching on the route', () => {
    const booked: Item = {
      kind: 'flight',
      title: 'TP 1351 to Lisbon',
      start: '2027-05-01T08:05',
      number: 'TP 1351',
      to: { code: 'LIS', name: 'Humberto Delgado' },
      confirmation: 'QX7Y2P',
    };
    const { trip, added, updated } = mergeItems(plan, [booked]);
    expect({ added, updated }).toEqual({ added: 0, updated: 1 });
    expect(trip.days[0]!.items[0]).toEqual(booked);
    expect(trip.days[0]!.items).toHaveLength(3);
  });

  it('inserts a timed booking in time order and keeps untimed items in place', () => {
    const tour: Item = { kind: 'activity', title: 'Tuk-tuk tour', start: '2027-05-01T15:00' };
    const { trip } = mergeItems(plan, [tour]);
    expect(trip.days[0]!.items.map((item) => item.title)).toEqual([
      'Fly to Lisbon',
      'Lunch in Alfama',
      'Tuk-tuk tour',
      'Sunset at Miradouro',
    ]);
  });

  it('creates missing days and widens the trip', () => {
    const early: Item = { kind: 'lodging', title: 'Airport hotel', start: '2027-04-30' };
    const late: Item = { kind: 'activity', title: 'Fado night', start: '2027-05-03T21:00' };
    const later: Item = { kind: 'flight', title: 'Home', start: '2027-05-05T10:00' };
    const { trip, added } = mergeItems(plan, [later, early, late]);
    expect(added).toBe(3);
    expect(trip.start).toBe('2027-04-30');
    expect(trip.end).toBe('2027-05-05');
    expect(trip.days.map((day) => day.date)).toEqual([
      '2027-04-30',
      '2027-05-01',
      '2027-05-02',
      '2027-05-03',
      '2027-05-05',
    ]);
  });

  it('is idempotent: importing the same email twice changes nothing more', () => {
    const hotel: Item = {
      kind: 'lodging',
      title: 'Memmo Alfama',
      start: '2027-05-01T15:00',
      confirmation: 'ABC123',
    };
    const once = mergeItems(plan, [hotel]);
    const twice = mergeItems(once.trip, [hotel]);
    expect(twice.trip).toEqual(once.trip);
    expect({ added: twice.added, updated: twice.updated }).toEqual({ added: 0, updated: 1 });
  });

  it('moves a stay whose dates changed, matching on the confirmation code', () => {
    const hotel: Item = {
      kind: 'lodging',
      title: 'Memmo Alfama',
      start: '2027-05-01T15:00',
      confirmation: 'ABC123',
    };
    const first = mergeItems(plan, [hotel]).trip;
    const moved = mergeItems(first, [{ ...hotel, start: '2027-05-02T15:00' }]).trip;
    const titles = moved.days.map((day) => day.items.map((item) => item.title));
    expect(titles[0]).not.toContain('Memmo Alfama');
    expect(titles[1]).toContain('Memmo Alfama');
  });

  it('keeps both legs of a round trip that share one confirmation code', () => {
    const [outbound, inbound] = [japan.days[0]!.items[0]!, japan.days[4]!.items[1]!];
    expect(outbound.confirmation).toBe(inbound.confirmation);
    const { trip, added, updated } = mergeItems(japan, [outbound, inbound]);
    expect({ added, updated }).toEqual({ added: 0, updated: 2 });
    expect(trip).toEqual(japan);
  });

  it('matches flights by number, ignoring spaces and case', () => {
    const { updated } = mergeItems(japan, [
      { kind: 'flight', title: 'MU516', start: '2027-03-31T15:05', number: 'mu516' },
    ]);
    expect(updated).toBe(1);
  });

  it('does not change its input', () => {
    const before = JSON.stringify(plan);
    mergeItems(plan, [{ kind: 'activity', title: 'New', start: '2027-05-01T12:00' }]);
    expect(JSON.stringify(plan)).toBe(before);
  });
});

describe('findTripFor', () => {
  const trips = [
    { id: 'japan', title: '春の日本 🌸 Tokyo & Kyoto', start: '2027-03-27', end: '2027-03-31' },
    { id: 'lisbon', title: 'Lisbon', start: '2027-05-01', end: '2027-05-03' },
  ];

  it('prefers a title match from the hint', () => {
    expect(findTripFor(trips, ['2027-03-28'], { title: 'lisbon' })?.id).toBe('lisbon');
  });

  it('falls back to dates, with slack for travel days', () => {
    expect(findTripFor(trips, ['2027-04-29'])?.id).toBe('lisbon');
  });

  it('uses the hint dates', () => {
    expect(findTripFor(trips, [], { start: '2027-03-30' })?.id).toBe('japan');
  });

  it('returns nothing when no trip fits', () => {
    expect(findTripFor(trips, ['2027-09-01'])).toBeUndefined();
  });

  it('matches a trip without dates only by title', () => {
    const someday = [...trips, { id: 'sd', title: 'San Diego' }];
    expect(findTripFor(someday, ['2027-09-01'], { title: 'San Diego' })?.id).toBe('sd');
    expect(findTripFor(someday, ['2027-09-01'])).toBeUndefined();
  });
});

describe('mergeItems with ideas', () => {
  const sanDiego = validTrip(sanDiegoTrip);

  it('adds an undated item to the ideas', () => {
    const kayak: Item = { kind: 'activity', title: 'La Jolla kayaks', durationMinutes: 120 };
    const { trip, added } = mergeItems(sanDiego, [kayak]);
    expect(added).toBe(1);
    expect(trip.ideas?.at(-1)).toEqual(kayak);
    expect(trip.days).toEqual(sanDiego.days);
  });

  it('updates an idea instead of adding it twice', () => {
    const whales: Item = { kind: 'activity', title: 'whale watching 🐋', provider: 'Hornblower' };
    const { trip, added, updated } = mergeItems(sanDiego, [whales]);
    expect({ added, updated }).toEqual({ added: 0, updated: 1 });
    expect(trip.ideas).toHaveLength(sanDiego.ideas!.length);
    expect(trip.ideas?.[0]).toMatchObject({ title: 'whale watching 🐋', provider: 'Hornblower' });
  });

  it('schedules an idea once it is booked for a day', () => {
    const booked: Item = {
      kind: 'activity',
      title: 'Whale watching 🐋',
      start: '2027-02-13T09:30',
      end: '2027-02-13T13:00',
      status: 'booked',
      confirmation: 'FC-55120',
    };
    const { trip, updated } = mergeItems(sanDiego, [booked]);
    expect(updated).toBe(1);
    expect(trip.ideas?.map((idea) => idea.title)).not.toContain('Whale watching 🐋');
    const day = trip.days.find((d) => d.date === '2027-02-13');
    expect(day?.items[0]).toMatchObject({ ...booked, durationMinutes: 210 });
    // The exact time replaces the rough "morning".
    expect(day?.items[0]?.timeOfDay).toBeUndefined();
  });

  it('confirms a "maybe" on its day', () => {
    const zoo: Item = {
      kind: 'activity',
      title: 'San Diego Zoo',
      start: '2027-02-14T09:00',
      status: 'booked',
    };
    const { trip, updated } = mergeItems(sanDiego, [zoo]);
    expect(updated).toBe(1);
    const day = trip.days.find((d) => d.date === '2027-02-14');
    expect(day?.items).toHaveLength(1);
    expect(day?.items[0]).toMatchObject({ status: 'booked', start: '2027-02-14T09:00' });
    expect(day?.items[0]?.timeOfDay).toBeUndefined();
  });

  it('gives an undated trip its dates from the first dated item', () => {
    const someday = validTrip({ title: 'Someday', ideas: [{ kind: 'note', title: 'Go' }] });
    expect(someday.start).toBeUndefined();
    const { trip } = mergeItems(someday, [{ kind: 'flight', title: 'Out', start: '2027-07-01' }]);
    expect({ start: trip.start, end: trip.end }).toEqual({
      start: '2027-07-01',
      end: '2027-07-01',
    });
  });
});

describe('mergeExpenses', () => {
  const parsed = parseExpenses(sanDiegoReceipts);
  if (!parsed.ok) throw new Error(formatIssues(parsed.issues));
  const receipts = parsed.value.expenses;

  it('adds new expenses and skips a receipt read twice', () => {
    const once = mergeExpenses([], receipts);
    expect({ added: once.added, duplicates: once.duplicates }).toEqual({ added: 3, duplicates: 0 });
    const twice = mergeExpenses(once.expenses, receipts);
    expect({ added: twice.added, duplicates: twice.duplicates }).toEqual({
      added: 0,
      duplicates: 3,
    });
    expect(twice.expenses).toEqual(once.expenses);
  });

  it('keeps two equal amounts at different places', () => {
    const coffee: Expense = { title: 'Coffee', amount: 9, currency: 'USD', date: '2027-02-13' };
    const { added } = mergeExpenses([coffee], [{ ...coffee, title: 'Parking' }]);
    expect(added).toBe(1);
  });
});
