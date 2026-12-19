import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';

import { ExpensesSchema } from './expense';
import { japanTrip } from './fixtures/japan';
import { sanDiegoReceipts, sanDiegoTrip } from './fixtures/san-diego';
import { AdditionsSchema, TripSchema } from './itinerary';
import { formatIssues, parseAdditions, parseExpenses, parseTrip, type Result } from './validate';

const minimal = {
  title: 'Weekend in Lisbon',
  start: '2027-05-01',
  end: '2027-05-02',
  days: [{ date: '2027-05-01', items: [{ kind: 'activity', title: 'Tram 28' }] }],
};

function issues<T>(result: Result<T>) {
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.issues;
}

function paths<T>(result: Result<T>) {
  return issues(result).map((issue) => issue.path);
}

/** A copy of the minimal trip with the first item replaced. */
function withItem(item: Record<string, unknown>) {
  return { ...minimal, days: [{ date: '2027-05-01', items: [item] }] };
}

describe('parseTrip', () => {
  it('accepts a minimal trip', () => {
    const result = parseTrip(minimal);
    expect(result).toEqual({ ok: true, value: minimal });
  });

  it('accepts the five-day Japan trip and normalizes it', () => {
    const result = parseTrip(japanTrip);
    if (!result.ok) throw new Error(formatIssues(result.issues));
    const trip = result.value;
    expect(trip.currency).toBe('JPY');
    expect(trip.days).toHaveLength(5);
    const [flight, train, hotel] = trip.days[0]!.items;
    expect(flight?.from).toEqual({ code: 'PVG', name: 'Shanghai Pudong' });
    expect(flight?.price).toEqual({ amount: 3280, currency: 'CNY' });
    expect(train).toMatchObject({ start: '2027-03-27T14:30', end: '2027-03-27T14:50' });
    expect(hotel).toMatchObject({ start: '2027-03-27T15:00', end: '2027-03-29T11:00' });
    expect(trip.days[3]!.items[2]).toEqual({
      kind: 'note',
      title: 'Cherry blossoms peak around now 🌸',
      notes: '桜の見頃です。',
    });
  });

  it('accepts a partly planned trip with ideas', () => {
    const result = parseTrip(sanDiegoTrip);
    if (!result.ok) throw new Error(formatIssues(result.issues));
    const trip = result.value;
    expect(trip.days.map((day) => day.date)).toEqual(['2027-02-12', '2027-02-14']);
    expect(trip.days[1]!.items[0]).toMatchObject({ status: 'maybe', timeOfDay: 'morning' });
    expect(trip.ideas?.map((idea) => idea.title)).toContain('Whale watching 🐋');
    expect(parseTrip(trip)).toEqual(result);
  });

  it('accepts a trip with only ideas and no dates yet', () => {
    const result = parseTrip({
      title: 'San Diego someday',
      ideas: [{ kind: 'activity', title: 'Whale watching', timeOfDay: 'morning' }],
    });
    if (!result.ok) throw new Error(formatIssues(result.issues));
    expect(result.value).toEqual({
      title: 'San Diego someday',
      days: [],
      ideas: [{ kind: 'activity', title: 'Whale watching', timeOfDay: 'morning' }],
    });
  });

  it('takes missing trip dates from the days', () => {
    const result = parseTrip({ title: minimal.title, days: minimal.days });
    expect(result.ok && [result.value.start, result.value.end]).toEqual([
      '2027-05-01',
      '2027-05-01',
    ]);
  });

  it.each([
    ['nothing in it', { title: 'Empty', days: [] }, 'days'],
    [
      'a start but no end',
      { title: 'x', start: '2027-05-01', ideas: [{ kind: 'note', title: 'y' }] },
      'end',
    ],
    [
      'an idea with a date',
      { ...minimal, ideas: [{ kind: 'note', title: 'y', start: '2027-05-01' }] },
      'ideas[0].start',
    ],
    [
      'a time and a time of day',
      withItem({ kind: 'activity', title: 'x', start: '10:00', timeOfDay: 'morning' }),
      'days[0].items[0].timeOfDay',
    ],
    [
      'an unknown status',
      withItem({ kind: 'activity', title: 'x', status: 'confirmed' }),
      'days[0].items[0].status',
    ],
    [
      'a zero duration',
      withItem({ kind: 'activity', title: 'x', durationMinutes: 0 }),
      'days[0].items[0].durationMinutes',
    ],
  ])('rejects a trip with %s', (_, input, path) => {
    expect(paths(parseTrip(input))).toContain(path);
  });

  it('is idempotent', () => {
    const once = parseTrip(japanTrip);
    if (!once.ok) throw new Error('expected a valid trip');
    expect(parseTrip(once.value)).toEqual(once);
  });

  it('trims text and drops nothing else', () => {
    const result = parseTrip({ ...minimal, title: '  Lisbon  ', destination: ' Portugal ' });
    expect(result.ok && result.value.title).toBe('Lisbon');
    expect(result.ok && result.value.destination).toBe('Portugal');
  });

  it('sorts days and merges days with the same date', () => {
    const result = parseTrip({
      ...minimal,
      days: [
        { date: '2027-05-02', items: [{ kind: 'note', title: 'Fly home' }] },
        { date: '2027-05-01', title: 'Alfama', items: [{ kind: 'note', title: 'A' }] },
        { date: '2027-05-01', items: [{ kind: 'note', title: 'B' }] },
      ],
    });
    if (!result.ok) throw new Error(formatIssues(result.issues));
    expect(result.value.days.map((day) => day.date)).toEqual(['2027-05-01', '2027-05-02']);
    expect(result.value.days[0]).toEqual({
      date: '2027-05-01',
      title: 'Alfama',
      items: [
        { kind: 'note', title: 'A' },
        { kind: 'note', title: 'B' },
      ],
    });
  });

  it('accepts an overnight flight across time zones', () => {
    const result = parseTrip(
      withItem({
        kind: 'flight',
        title: 'Lisbon to Tokyo',
        start: '22:10',
        startTz: 'Europe/Lisbon',
        end: '2027-05-02T18:30',
        endTz: 'Asia/Tokyo',
      }),
    );
    expect(result.ok).toBe(true);
  });

  it.each([
    ['no title', { ...minimal, title: '' }, 'title'],
    ['a blank title', { ...minimal, title: '   ' }, 'title'],
    ['no days', { ...minimal, days: [] }, 'days'],
    ['an impossible date', { ...minimal, start: '2027-02-30' }, 'start'],
    ['a bad time zone', { ...minimal, tz: 'Lisbon' }, 'tz'],
    ['a bad currency', { ...minimal, currency: 'EURO' }, 'currency'],
    ['an unknown field', { ...minimal, budget: 1000 }, ''],
    ['a string instead of an object', 'Lisbon', ''],
  ])('rejects %s', (_, input, path) => {
    expect(paths(parseTrip(input))).toContain(path);
  });

  it('rejects a trip that ends before it starts', () => {
    const ordered = parseTrip({
      ...minimal,
      start: '2027-05-02',
      end: '2027-05-01',
      days: [{ date: '2027-05-01', items: [] }],
    });
    expect(issues(ordered).map((issue) => issue.message)).toContain(
      'The trip ends before it starts.',
    );
  });

  it('rejects a day outside the trip', () => {
    const result = parseTrip({ ...minimal, days: [{ date: '2027-05-03', items: [] }] });
    expect(paths(result)).toEqual(['days[0].date']);
  });

  it.each([
    ['an unknown kind', { kind: 'boat', title: 'Ferry' }, 'days[0].items[0].kind'],
    ['no title', { kind: 'note' }, 'days[0].items[0].title'],
    [
      'a UTC offset',
      { kind: 'note', title: 'x', start: '2027-05-01T10:00Z' },
      'days[0].items[0].start',
    ],
    ['a free-text time', { kind: 'note', title: 'x', start: 'morning' }, 'days[0].items[0].start'],
    [
      'a start on another day',
      { kind: 'note', title: 'x', start: '2027-05-02T10:00' },
      'days[0].items[0].start',
    ],
    [
      'an end before the start',
      { kind: 'activity', title: 'x', start: '10:00', end: '09:00' },
      'days[0].items[0].end',
    ],
    [
      'a negative price',
      { kind: 'note', title: 'x', price: { amount: -1, currency: 'EUR' } },
      'days[0].items[0].price.amount',
    ],
    [
      'a javascript: url',
      { kind: 'note', title: 'x', url: 'javascript:alert(1)' },
      'days[0].items[0].url',
    ],
    [
      'a bad latitude',
      { kind: 'activity', title: 'x', place: { lat: 91 } },
      'days[0].items[0].place.lat',
    ],
    ['an empty place', { kind: 'activity', title: 'x', place: {} }, 'days[0].items[0].place'],
    [
      'a latitude without a longitude',
      { kind: 'activity', title: 'x', place: { name: 'Belém', lat: 38.69 } },
      'days[0].items[0].place.lng',
    ],
    ['transport without a mode', { kind: 'transport', title: 'Bus' }, 'days[0].items[0].mode'],
    [
      'a flight with a place',
      { kind: 'flight', title: 'x', place: { name: 'LIS' } },
      'days[0].items[0].place',
    ],
    ['a hotel with a seat', { kind: 'lodging', title: 'x', seat: '1A' }, 'days[0].items[0].seat'],
    ['an unknown item field', { kind: 'note', title: 'x', emoji: '🌸' }, 'days[0].items[0]'],
  ])('rejects an item with %s', (_, item, path) => {
    expect(paths(parseTrip(withItem(item)))).toContain(path);
  });

  it('explains problems in a form a model can act on', () => {
    const result = parseTrip(withItem({ kind: 'transport', title: 'Bus', seat: '3' }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(formatIssues(result.issues)).toBe('days[0].items[0].mode: Transport needs a mode.');
  });
});

describe('parseAdditions', () => {
  const hotel = {
    kind: 'lodging',
    title: 'Memmo Alfama',
    start: '2027-05-01T15:00',
    end: '2027-05-02T11:00',
    confirmation: 'abc123',
    price: { amount: 410, currency: 'eur' },
  };

  it('accepts bookings with a trip hint', () => {
    const result = parseAdditions({ items: [hotel], trip: { title: 'Lisbon' } });
    if (!result.ok) throw new Error(formatIssues(result.issues));
    expect(result.value.items[0]?.price?.currency).toBe('EUR');
    expect(result.value.trip).toEqual({ title: 'Lisbon' });
  });

  it('accepts undated ideas next to dated plans', () => {
    const result = parseAdditions({
      items: [
        { kind: 'activity', title: 'Whale watching', status: 'maybe' },
        { kind: 'activity', title: 'Zoo', start: '2027-02-14', timeOfDay: 'morning' },
      ],
    });
    expect(result.ok).toBe(true);
  });

  it('drops an empty trip hint', () => {
    const result = parseAdditions({ items: [hotel], trip: {} });
    expect(result.ok && 'trip' in result.value).toBe(false);
  });

  it.each([
    ['no items', { items: [] }, 'items'],
    [
      'an item with only a time',
      { items: [{ kind: 'note', title: 'x', start: '10:00' }] },
      'items[0].start',
    ],
    [
      'an end without a start',
      { items: [{ kind: 'note', title: 'x', end: '2027-05-01' }] },
      'items[0].end',
    ],
    ['a bad hint date', { items: [hotel], trip: { start: 'May' } }, 'trip.start'],
  ])('rejects %s', (_, input, path) => {
    expect(paths(parseAdditions(input))).toContain(path);
  });
});

describe('parseExpenses', () => {
  const dinner = { title: 'Dinner', amount: 60, currency: 'usd', date: '2027-02-12' };

  it('accepts receipts and normalizes them', () => {
    const result = parseExpenses(sanDiegoReceipts);
    if (!result.ok) throw new Error(formatIssues(result.issues));
    const [hodads] = result.value.expenses;
    expect(hodads).toMatchObject({ currency: 'USD', time: '19:42', paidBy: 'Sam' });
    expect(hodads?.lineItems).toHaveLength(4);
    expect(parseExpenses(result.value)).toEqual(result);
  });

  it('accepts a quick manual entry', () => {
    expect(
      parseExpenses({ expenses: [{ title: 'Ice cream', amount: 7.5, currency: 'USD' }] }).ok,
    ).toBe(true);
  });

  it('allows a split by amounts that is a cent off per person', () => {
    const split = [
      { name: 'A', amount: 33.33 },
      { name: 'B', amount: 33.33 },
      { name: 'C', amount: 33.33 },
    ];
    expect(parseExpenses({ expenses: [{ ...dinner, amount: 100, split }] }).ok).toBe(true);
  });

  it.each([
    ['no expenses', { expenses: [] }, 'expenses'],
    ['a zero amount', { expenses: [{ ...dinner, amount: 0 }] }, 'expenses[0].amount'],
    [
      'minor units as a string',
      { expenses: [{ ...dinner, amount: '6000' }] },
      'expenses[0].amount',
    ],
    [
      'a time without a date',
      { expenses: [{ title: 'x', amount: 1, currency: 'USD', time: '10:00' }] },
      'expenses[0].time',
    ],
    ['a bad time', { expenses: [{ ...dinner, time: '7pm' }] }, 'expenses[0].time'],
    [
      'an unknown category',
      { expenses: [{ ...dinner, category: 'beer' }] },
      'expenses[0].category',
    ],
    [
      'a split that does not add up',
      {
        expenses: [
          {
            ...dinner,
            split: [
              { name: 'A', amount: 20 },
              { name: 'B', amount: 20 },
            ],
          },
        ],
      },
      'expenses[0].split',
    ],
    [
      'a split that mixes shares and amounts',
      {
        expenses: [
          {
            ...dinner,
            split: [
              { name: 'A', amount: 30 },
              { name: 'B', share: 1 },
            ],
          },
        ],
      },
      'expenses[0].split',
    ],
    [
      'someone in the split twice',
      { expenses: [{ ...dinner, split: [{ name: 'Sam' }, { name: 'sam' }] }] },
      'expenses[0].split[1].name',
    ],
  ])('rejects %s', (_, input, path) => {
    expect(paths(parseExpenses(input))).toContain(path);
  });
});

describe('JSON Schema', () => {
  it.each([
    ['trip', TripSchema, 'Item'],
    ['additions', AdditionsSchema, 'Item'],
    ['expenses', ExpensesSchema, 'Expense'],
  ])('emits a strict, compact schema for %s', (_, schema, def) => {
    const json = z.toJSONSchema(schema, { io: 'input' });
    const text = JSON.stringify(json);
    expect(json.type).toBe('object');
    expect(json.additionalProperties).toBe(false);
    expect(json.$defs?.[def]).toBeDefined();
    // Models see the date format in the schema, not only in error messages.
    expect(text).toContain('"pattern":"^\\\\d{4}-\\\\d{2}-\\\\d{2}$"');
    // Assistants load tool schemas into every chat, so size is a feature.
    expect(text.length).toBeLessThan(7000);
  });
});
