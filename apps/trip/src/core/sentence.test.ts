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
