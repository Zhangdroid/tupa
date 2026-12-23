import { expect, it } from 'vite-plus/test';
import given from '../../shared/Tests/sentences.json';
import { readSentence } from './sentence';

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
