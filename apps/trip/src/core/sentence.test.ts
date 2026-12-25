import { expect, it } from 'vite-plus/test';
import given from '../../shared/Tests/sentences.json';
import { firstOf, isRefund, readSentence, readTrip } from './sentence';

const { today, startDay, endDay, currency, people, cases } = given;
it.each(cases as [string, unknown][])('reads “%s”', (text, wanted) => {
  const found = readSentence(text, {
    today,
    startDay,
    endDay,
    currency,
    people: people.map((name) => ({ id: name, name })),
    monthFirst: true,
  });
  expect(found).toEqual(wanted);
});

it('says nothing about an empty line', () => {
  const context = { today, currency, people: [], monthFirst: false };
  expect(readSentence('  ', context)).toBeUndefined();
  expect(readSentence('4/5 Museum', context)).toMatchObject({ day: '2027-05-04' });
});

it('knows that 块 is the money of the trip', () => {
  const context = { today, currency: 'USD', people: [], monthFirst: true };
  expect(readSentence('刚才打车三十二块五', context)).toMatchObject({
    price: { minor: 3250, currency: 'USD' },
  });
});

it('needs no currency once this is an expense', () => {
  const context = { today, currency: 'USD', people: [], monthFirst: true };
  const minor = (text: string, spends = true) => {
    const draft = readSentence(text, { ...context, spends });
    return draft && 'price' in draft ? draft.price?.minor : undefined;
  };
  expect(minor('coffee 4.50')).toBe(450);
  expect(minor('4.50 coffee')).toBe(450);
  expect(minor('打车 32')).toBe(3200);
  expect(minor('coffee 4.50 yesterday')).toBe(450);
  expect(minor('coffee 4.50', false)).toBeUndefined();
  expect(minor('dinner for 3')).toBeUndefined();
  expect(minor('museum 3/5')).toBeUndefined();
  expect(minor('taxi 32 with Theo')).toBe(3200);
  expect(minor('taxi 32 yesterday')).toBe(3200);
});

it.each(given.several as [string, string, string][])('takes “%s” apart', (text, first, rest) => {
  const context = {
    ...{ today, startDay, endDay, currency, monthFirst: true },
    people: people.map((name) => ({ id: name, name })),
  };
  expect(firstOf(text, context)).toEqual({ first, rest });
});

it.each(given.trips as [string, object | null][])(
  'tells whether “%s” is a trip',
  (text, wanted) => {
    const context = { today, startDay, endDay, currency, people: [], monthFirst: true };
    expect(readTrip(text, context) ?? null).toEqual(wanted);
  },
);

it.each(given.refunds as [string, boolean][])('tells whether “%s” is a refund', (text, wanted) =>
  expect(isRefund(text)).toBe(wanted),
);

it('takes a small hour that is over for the night to come', () => {
  const context = { today, currency, people: [], monthFirst: true };
  const day = (clock: string) => {
    const draft = readSentence('半夜一点去酒吧', { ...context, clock });
    return draft && 'day' in draft ? draft.day : undefined;
  };
  expect(day('15:50')).toBe('2027-04-07');
  expect(day('00:20')).toBeUndefined();
});
