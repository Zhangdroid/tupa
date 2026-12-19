import { describe, expect, it } from 'vitest';

import { BookingDraftsSchema, bookingAdditions, bookingItem, bookingJsonSchema } from './booking';

describe('bookingItem', () => {
  it('turns a flight leg into a booked flight', () => {
    const item = bookingItem({
      kind: 'flight',
      title: 'Seattle to Reykjavík',
      confirmation: 'K7Q2XZ',
      startDate: '2026-12-26',
      startTime: '19:25',
      endDate: '2026-12-27',
      endTime: '06:10',
      fromCode: 'SEA',
      fromTerminal: 'S',
      toCode: 'KEF',
      carrier: 'Icelandair',
      number: 'FI 680',
      amount: 612.4,
      currency: 'USD',
    });
    expect(item).toMatchObject({
      kind: 'flight',
      status: 'booked',
      start: '2026-12-26T19:25',
      end: '2026-12-27T06:10',
      from: { code: 'SEA', terminal: 'S' },
      to: { code: 'KEF' },
      number: 'FI 680',
      price: { amount: 612.4, currency: 'USD' },
    });
  });

  it('keeps a stay at its place, without travel fields', () => {
    const item = bookingItem({
      kind: 'lodging',
      title: 'Hotel Borg',
      startDate: '2026-12-27',
      endDate: '2026-12-31',
      placeName: 'Hotel Borg',
      address: 'Pósthússtræti 11, Reykjavík',
      room: 'Deluxe Double',
      number: 'ignored',
    });
    expect(item).toMatchObject({
      kind: 'lodging',
      start: '2026-12-27',
      end: '2026-12-31',
      place: { name: 'Hotel Borg', address: 'Pósthússtræti 11, Reykjavík' },
      room: 'Deluxe Double',
    });
    expect(item).not.toHaveProperty('number');
  });

  it('gives a ride a mode, so it is valid', () => {
    expect(bookingItem({ kind: 'transport', title: 'Airport bus' })).toMatchObject({
      mode: 'other',
    });
  });
});

describe('bookingAdditions', () => {
  it('keeps the good drafts and drops the broken ones', () => {
    const result = bookingAdditions([
      { kind: 'activity', title: 'Blue Lagoon', startDate: '2026-12-28', startTime: '10:00' },
      { kind: 'lodging', title: 'Stay', startDate: '2026-12-31', endDate: '2026-12-27' },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.items.map((item) => item.title)).toEqual(['Blue Lagoon']);
  });

  it('is an error when nothing is left', () => {
    expect(bookingAdditions([]).ok).toBe(false);
  });
});

describe('the model schema', () => {
  it('is JSON Schema with the bookings array', () => {
    const schema = bookingJsonSchema() as { properties: { bookings: { type: string } } };
    expect(schema.properties.bookings.type).toBe('array');
    expect(BookingDraftsSchema.safeParse({ bookings: [] }).success).toBe(true);
  });
});
