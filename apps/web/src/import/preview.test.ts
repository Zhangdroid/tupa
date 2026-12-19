import {
  LINK_VERSION,
  encodeTripLink,
  parseAdditions,
  parseExpenses,
  parseTrip,
  type ImportPayload,
  type Result,
} from '@tupa/core';
import { japanTrip, sanDiegoReceipts, sanDiegoTrip } from '@tupa/core/fixtures';
import { describe, expect, it } from 'vite-plus/test';

import { PREVIEW_ROWS, readLink, totalsOf } from './preview';

const valid = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.message);
  return result.value;
};

/** The fragment of a link for a payload, as location.hash gives it. */
const hashOf = (payload: ImportPayload) => {
  const { url } = encodeTripLink(payload);
  return url.slice(url.indexOf('#'));
};

describe('readLink', () => {
  it('is empty without a fragment', () => {
    expect(readLink('')).toEqual({ status: 'empty' });
    expect(readLink('#')).toEqual({ status: 'empty' });
  });

  it('describes a trip: name, dates, destination, counts and the first items', () => {
    const trip = valid(parseTrip(japanTrip));
    const state = readLink(hashOf({ type: 'trip', trip }));
    if (state.status !== 'ok' || state.preview.type !== 'trip') throw new Error('no trip');
    const { preview } = state;
    const items = trip.days.flatMap((day) => day.items);
    expect(preview).toMatchObject({
      title: trip.title,
      start: trip.start,
      end: trip.end,
      days: trip.days.filter((day) => day.items.length > 0).length,
      plans: items.length,
      ideas: trip.ideas?.length ?? 0,
    });
    if (trip.destination !== undefined) expect(preview.destination).toBe(trip.destination);
    expect(preview.rows).toHaveLength(Math.min(PREVIEW_ROWS, items.length));
    expect(preview.rows[0]?.title).toBe(items[0]?.title);
    expect(preview.rows[0]?.when).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(preview.more).toBe(items.length + preview.ideas - preview.rows.length);
  });

  it('lists ideas after plans, with no date', () => {
    const trip = valid(
      parseTrip({
        title: 'Lisbon someday',
        ideas: [
          { kind: 'activity', title: 'Sintra' },
          { kind: 'restaurant', title: 'Pastéis de Belém' },
        ],
      }),
    );
    const state = readLink(hashOf({ type: 'trip', trip }));
    if (state.status !== 'ok' || state.preview.type !== 'trip') throw new Error('no trip');
    expect(state.preview).toMatchObject({ days: 0, plans: 0, ideas: 2, more: 0 });
    expect(state.preview.start).toBeUndefined();
    expect(state.preview.rows.map((row) => row.when)).toEqual([undefined, undefined]);
  });

  it('describes items to add: count, ideas and the trip they are for', () => {
    const additions = valid(
      parseAdditions({
        trip: { title: 'San Diego' },
        items: [
          { kind: 'activity', title: 'Whale watching', start: '2027-02-13T09:00' },
          { kind: 'activity', title: 'The zoo' },
        ],
      }),
    );
    const state = readLink(hashOf({ type: 'add', ...additions }));
    expect(state).toEqual({
      status: 'ok',
      preview: {
        type: 'add',
        trip: 'San Diego',
        count: 2,
        ideas: 1,
        rows: [
          { title: 'Whale watching', kind: 'activity', when: '2027-02-13T09:00' },
          { title: 'The zoo', kind: 'activity' },
        ],
        more: 0,
      },
    });
  });

  it('describes expenses: count and a total per currency', () => {
    const expenses = valid(parseExpenses(sanDiegoReceipts));
    const state = readLink(hashOf({ type: 'expenses', ...expenses }));
    if (state.status !== 'ok' || state.preview.type !== 'expenses') throw new Error('no expenses');
    expect(state.preview.count).toBe(expenses.expenses.length);
    expect(state.preview.totals).toEqual(totalsOf(expenses.expenses));
    expect(state.preview.rows[0]?.money).toEqual({
      amount: expenses.expenses[0]?.amount,
      currency: expenses.expenses[0]?.currency,
    });
  });

  it('accepts the San Diego fixture trip too', () => {
    const state = readLink(hashOf({ type: 'trip', trip: valid(parseTrip(sanDiegoTrip)) }));
    expect(state.status).toBe('ok');
  });

  it('reports a damaged link', () => {
    expect(readLink(`#${LINK_VERSION}.!!!`)).toEqual({ status: 'error', code: 'malformed' });
    expect(readLink('#hello')).toEqual({ status: 'error', code: 'malformed' });
  });

  it('reports a link from a newer version', () => {
    expect(readLink(`#${LINK_VERSION + 1}.abc`)).toEqual({
      status: 'error',
      code: 'unsupported-version',
    });
  });
});

describe('totalsOf', () => {
  it('sums by currency in order of appearance, rounded to cents', () => {
    expect(
      totalsOf([
        { amount: 0.1, currency: 'USD' },
        { amount: 1200, currency: 'JPY' },
        { amount: 0.2, currency: 'USD' },
      ]),
    ).toEqual([
      { currency: 'USD', amount: 0.3 },
      { currency: 'JPY', amount: 1200 },
    ]);
  });
});
