import type { CallToolResult } from '@modelcontextprotocol/server';
import {
  AdditionsSchema,
  ExpensesSchema,
  LINK_SOFT_LIMIT,
  TripSchema,
  decodeTripLink,
  parseTrip,
  readConfig,
  type Item,
} from '@tupa/core';
import { japanTrip, sanDiegoReceipts, sanDiegoTrip } from '@tupa/core/fixtures';
import { describe, expect, it } from 'vite-plus/test';

import {
  ImportResultSchema,
  LINK_META_KEY,
  addExpenses,
  addToTrip,
  importTrip,
  resultText,
} from './tools';

function text(result: CallToolResult): string {
  const first = result.content[0];
  return first?.type === 'text' ? first.text : '';
}

function structured(result: CallToolResult) {
  expect(result.isError, text(result)).toBeUndefined();
  return ImportResultSchema.parse(result.structuredContent);
}

/** The link, from the card's `_meta`, after checking the text carries the same one. */
function linkOf(result: CallToolResult): string {
  const link = result._meta?.[LINK_META_KEY];
  if (typeof link !== 'string') throw new Error('Expected a link.');
  expect(text(result).split('\n')).toContain(link);
  return link;
}

function firstLine(result: CallToolResult): string {
  return text(result).split('\n')[0] ?? '';
}

/** Deterministic text that compresses poorly, like booking references. */
function noise(seed: number, length: number): string {
  let x = seed + 1;
  let out = '';
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out += ((x >>> 16) % 36).toString(36);
  }
  return out;
}

const items: Item[] = [
  {
    kind: 'lodging',
    title: 'Hotel Gracery Shinjuku',
    start: '2027-03-27T15:00',
    end: '2027-03-29T11:00',
    confirmation: '4021 885 117',
    status: 'booked',
    place: { name: 'ホテルグレイスリー新宿' },
  },
  {
    kind: 'flight',
    title: 'Shanghai to Tokyo',
    start: '2027-03-27 09:40',
    startTz: 'Asia/Shanghai',
    number: 'NH 920',
    from: { code: 'pvg' },
    to: { code: 'hnd' },
  },
  { kind: 'activity', title: 'teamLab Planets 🎟️', start: '2027-03-28T15:00' },
  { kind: 'restaurant', title: 'Omakase somewhere', status: 'maybe', timeOfDay: 'evening' },
];

describe('importTrip', () => {
  const result = importTrip(japanTrip);

  it('summarizes the five-day trip', () => {
    expect(structured(result)).toMatchObject({
      type: 'trip',
      title: '春の日本 🌸 Tokyo & Kyoto',
      start: '2027-03-27',
      end: '2027-03-31',
      days: 5,
      items: 17,
      ideas: 0,
      long: false,
    });
  });

  it('returns a link that decodes to the normalized trip', () => {
    const link = linkOf(result);
    const { linkLength } = structured(result);
    expect(link).toMatch(/^https:\/\/tupa\.one\/i#3\.[\w-]+$/);
    expect(linkLength).toBe(link.length);
    const normalized = parseTrip(japanTrip);
    if (!normalized.ok) throw new Error('Expected a valid trip.');
    expect(decodeTripLink(link)).toEqual({
      ok: true,
      value: { type: 'trip', trip: normalized.value },
    });
  });

  it('tells the model what it made, with the link on a line of its own', () => {
    expect(firstLine(result)).toBe(
      'The trip "春の日本 🌸 Tokyo & Kyoto" (2027-03-27 to 2027-03-31) is ready to import: 5 days, 17 items (2 flights, 2 stays, 3 transfers, 7 activities, 2 restaurants, 1 note).',
    );
    expect(Object.keys(structured(result))).not.toContain('link');
  });

  it('counts ideas in a partly planned trip', () => {
    const partly = importTrip(sanDiegoTrip);
    expect(structured(partly)).toMatchObject({ days: 5, items: 8, ideas: 4 });
    expect(text(partly).split('\n').slice(0, 2)).toEqual([
      'The trip "San Diego with the kids" (2027-02-12 to 2027-02-16) is ready to import: 5 days, 8 items (1 flight, 1 stay, 4 activities, 1 restaurant, 1 note).',
      '4 items have no day yet and stay ideas.',
    ]);
  });

  it('accepts a trip without dates', () => {
    const someday = importTrip({
      title: 'San Diego someday',
      ideas: [{ kind: 'activity', title: 'Whale watching' }],
    });
    expect(structured(someday)).toMatchObject({ items: 1, ideas: 1 });
    expect(structured(someday).start).toBeUndefined();
    expect(firstLine(someday)).toBe(
      'The trip "San Diego someday" is ready to import: no dates yet, 1 item (1 activity).',
    );
  });

  it('builds links on another base', () => {
    const link = linkOf(
      importTrip(japanTrip, {
        config: readConfig({ TUPA_LINK_ORIGIN: 'http://localhost:8081' }),
      }),
    );
    expect(link.startsWith('http://localhost:8081/i#3.')).toBe(true);
    expect(decodeTripLink(link).ok).toBe(true);
  });

  it('returns a tool error that names each bad field', () => {
    const bad = importTrip({ ...japanTrip, end: '2027-03-26', tz: 'Tokyo' });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent).toBeUndefined();
    const lines = text(bad).split('\n');
    expect(lines[0]).toBe('The trip is not valid. Fix these fields and call the tool again:');
    expect(lines).toContain('end: The trip ends before it starts.');
    expect(lines.some((line) => line.startsWith('tz: '))).toBe(true);
  });

  it('refuses a trip too large for a link instead of returning one the app would reject', () => {
    const days = Array.from({ length: 30 }, (_, d) => ({
      date: `2027-06-${String(d + 1).padStart(2, '0')}`,
      items: Array.from({ length: 20 }, (_, i) => ({
        kind: 'note',
        title: `Note ${i + 1}`,
        notes: noise(d * 100 + i, 2000),
      })),
    }));
    const big = importTrip({ title: 'Too much', start: '2027-06-01', end: '2027-06-30', days });
    expect(big.isError).toBe(true);
    expect(text(big)).toBe(
      'This is too much for one Tupa link. Shorten long notes and leave out optional details, then call the tool again.',
    );
  });
});

describe('addToTrip', () => {
  const result = addToTrip({ items, trip: { title: '春の日本' } });

  it('summarizes the items, the ideas and the dates they cover', () => {
    expect(structured(result)).toEqual({
      type: 'add',
      title: '春の日本',
      start: '2027-03-27',
      end: '2027-03-28',
      items: 4,
      ideas: 1,
      kinds: { lodging: 1, flight: 1, activity: 1, restaurant: 1 },
      linkLength: expect.any(Number),
      long: false,
    });
    expect(text(result).split('\n').slice(0, 3)).toEqual([
      '4 items are ready to add to "春の日本" (2027-03-27 to 2027-03-28): 1 flight, 1 stay, 1 activity, 1 restaurant.',
      '1 item has no day and goes to the ideas.',
      'Tupa adds them to the matching trip and updates any it already has instead of duplicating them.',
    ]);
  });

  it('returns a link that decodes to the normalized items', () => {
    const decoded = decodeTripLink(linkOf(result));
    if (!decoded.ok || decoded.value.type !== 'add') throw new Error('Expected additions.');
    expect(decoded.value.trip).toEqual({ title: '春の日本' });
    expect(decoded.value.items[1]).toMatchObject({
      start: '2027-03-27T09:40',
      to: { code: 'HND' },
    });
  });

  it('adds one idea without a trip hint', () => {
    const one = addToTrip({ items: [{ kind: 'activity', title: 'Whale watching' }] });
    expect(structured(one)).toMatchObject({ items: 1, ideas: 1 });
    expect(firstLine(one)).toBe('1 item is ready to add: 1 activity.');
  });

  it('rejects an item with a time but no date', () => {
    const bad = addToTrip({ items: [{ kind: 'activity', title: 'Show', start: '19:00' }] });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toContain('items[0].start: Give the start with its date');
  });

  it('asks for smaller groups when the items are too large for a link', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({
      kind: 'activity',
      title: `Ticket ${i + 1}`,
      start: '2027-06-01',
      notes: noise(i, 2000),
      url: `https://example.com/${noise(i + 1000, 1900)}`,
    }));
    const big = addToTrip({ items: many });
    expect(big.isError).toBe(true);
    expect(text(big)).toContain('smaller groups');
  });
});

describe('addExpenses', () => {
  const result = addExpenses(sanDiegoReceipts);

  it('summarizes the receipts with totals by currency', () => {
    expect(structured(result)).toMatchObject({
      type: 'expenses',
      title: 'San Diego with the kids',
      start: '2027-02-12',
      end: '2027-02-14',
      items: 3,
      totals: [{ currency: 'USD', amount: 305.77 }],
    });
    expect(text(result).split('\n').slice(0, 2)).toEqual([
      '3 expenses are ready to add to "San Diego with the kids" (2027-02-12 to 2027-02-14), 305.77 USD in total.',
      'Tupa skips any it already has.',
    ]);
  });

  it('returns a link that decodes to the normalized expenses', () => {
    const decoded = decodeTripLink(linkOf(result));
    if (!decoded.ok || decoded.value.type !== 'expenses') throw new Error('Expected expenses.');
    expect(decoded.value.expenses[0]).toMatchObject({
      merchant: 'Hodad’s',
      currency: 'USD',
      split: [{ name: 'Sam' }, { name: 'Riley' }],
    });
  });

  it('keeps currencies apart', () => {
    const mixed = addExpenses({
      expenses: [
        { title: 'Taxi', amount: 2400, currency: 'JPY' },
        { title: 'Coffee', amount: 4.5, currency: 'USD' },
      ],
    });
    expect(structured(mixed).totals).toEqual([
      { currency: 'JPY', amount: 2400 },
      { currency: 'USD', amount: 4.5 },
    ]);
    expect(firstLine(mixed)).toBe(
      '2 expenses are ready to add, 2400.00 JPY and 4.50 USD in total.',
    );
  });

  it('explains a split that does not add up', () => {
    const bad = addExpenses({
      expenses: [
        {
          title: 'Dinner',
          amount: 60,
          currency: 'USD',
          split: [
            { name: 'A', amount: 20 },
            { name: 'B', amount: 20 },
          ],
        },
      ],
    });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toContain('expenses[0].split: The split adds up to 40, not the total of 60.');
  });
});

describe('input the SDK already validated', () => {
  it.each([
    [
      'import_trip',
      () => importTrip(sanDiegoTrip),
      () => importTrip(TripSchema.parse(sanDiegoTrip), { validated: true }),
    ],
    [
      'add_to_trip',
      () => addToTrip({ items }),
      () => addToTrip(AdditionsSchema.parse({ items }), { validated: true }),
    ],
    [
      'add_expenses',
      () => addExpenses(sanDiegoReceipts),
      () => addExpenses(ExpensesSchema.parse(sanDiegoReceipts), { validated: true }),
    ],
  ])('gives %s the same result with only normalization', (_, full, normalizeOnly) => {
    expect(normalizeOnly()).toEqual(full());
  });
});

describe('resultText', () => {
  it('warns about links over the soft limit', () => {
    const lines = resultText(
      {
        type: 'add',
        items: 1,
        kinds: { note: 1 },
        linkLength: LINK_SOFT_LIMIT + 1500,
        long: true,
      },
      'https://tupa.one/i#2.x',
    ).split('\n');
    expect(lines.at(-1)).toBe(
      'The link is 7.5 KB, over the 6 KB that every app handles. Some apps may cut it off, so share it whole, or split the import into smaller parts.',
    );
  });
});
