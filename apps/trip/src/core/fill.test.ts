import { expect, it } from 'vite-plus/test';
import { fill } from './fill';
import { readSentence } from './sentence';

const context = {
  today: '2027-04-06',
  startDay: '2027-04-05',
  endDay: '2027-04-11',
  currency: 'JPY',
  people: [
    { id: 'me', name: 'Lin' },
    { id: 'mia', name: 'Mia' },
  ],
  monthFirst: true,
};
const read = (text: string, known?: Parameters<typeof fill>[1]) =>
  fill(readSentence(text, context), known);

it('names only the fields that the sentence speaks of', () => {
  expect(read('Museum visit tomorrow at 10 AM')).toEqual({
    kind: 'activity',
    stop: { day: '2027-04-07', time: '10:00' },
    expense: { day: '2027-04-07' },
  });
  expect(read('')).toEqual({ kind: undefined, stop: {}, expense: {} });
});

it('gives the price to both forms, so that a change of the kind keeps it', () => {
  const { kind, stop, expense } = read('Mia paid 2400 yen for the taxi');
  expect(kind).toBe('expense');
  expect(expense).toMatchObject({ price: '2400', currency: 'JPY', payer: 'mia' });
  expect(stop).toMatchObject({ price: '2400', currency: 'JPY' });
});

it('keeps the kind once it is known, unless the words name another one', () => {
  expect(read('Kinkaku-ji', 'stay').kind).toBeUndefined();
  expect(read('Dinner', 'expense').kind).toBeUndefined();
  expect(read('Dinner', 'activity').kind).toBe('meal');
  expect(read('Taxi 2400 yen', 'activity').kind).toBe('expense');
});

it('leaves the day open for something that is only a maybe', () => {
  expect(read('Maybe visit Nara').stop).toEqual({ day: '' });
  expect(read('Maybe dinner tomorrow').stop).toEqual({ day: '2027-04-07', status: 'maybe' });
});

it('puts what there is to buy on the list', () => {
  expect(read('todo buy sunscreen')).toEqual({ kind: 'task', stop: {}, expense: {} });
});
