import given from '../../shared/Tests/understand.json';
import { expect, it } from 'vite-plus/test';
import { readSentence, type SentenceContext } from './sentence';
import { combine, question, understand } from './understand';

const context: SentenceContext = {
  today: '2027-04-04',
  startDay: '2027-04-06',
  endDay: '2027-04-10',
  currency: 'USD',
  people: [
    { id: 'lin', name: 'Lin' },
    { id: 'mia', name: 'Mia' },
  ],
  monthFirst: true,
};
const nothing = {
  kind: 'activity',
  day: 'none',
  time: null,
  endTime: null,
  nights: null,
  place: null,
  people: [],
  number: null,
  amount: null,
  payer: 'none',
  maybe: false,
  title: '',
};
/** The label that a model picks for a day. */
const label = (day: string, asked = context) =>
  question('x', asked).schema.properties.day.enum.find((name) => name.endsWith(day))!;
const read = (line: string, answer: Record<string, unknown>) =>
  combine(line, context, { ...nothing, ...answer }, readSentence(line, context));

it('fills in what a model understood', () => {
  expect(
    read('旅行中第二天我们想去上野动物园', {
      day: label('2027-04-07'),
      place: '上野动物园',
      title: '上野动物园',
    }),
  ).toEqual({
    form: 'stop',
    title: '上野动物园',
    kind: 'activity',
    day: '2027-04-07',
    place: '上野动物园',
  });
  expect(
    read('Mia paid eighty five dollars for lunch', {
      kind: 'meal',
      amount: 85,
      payer: 'Mia',
      title: 'Lunch',
    }),
  ).toMatchObject({
    form: 'expense',
    title: 'Lunch',
    price: { minor: 8500, currency: 'USD' },
    payer: 'mia',
  });
});

it('drops what the line does not say', () => {
  const draft = read('the last evening just grab ramen somewhere', {
    kind: 'meal',
    day: label('2027-04-10'),
    time: '18:00',
    place: 'Ichiran',
    number: 'UA 1',
    people: ['Mia'],
    title: '吃拉面',
  });
  expect(draft).toMatchObject({ form: 'stop', kind: 'meal', day: '2027-04-10' });
  for (const field of ['time', 'place', 'number', 'people'])
    expect(draft).not.toHaveProperty(field);
  expect(draft!.title).toContain('ramen');
});

it('keeps a booking code out of every other field', () => {
  const draft = read('Dinner at Nishiki tomorrow at 7 pm code 88123', {
    kind: 'meal',
    day: label('2027-04-07'),
    time: '19:00',
    place: 'Nishiki 88123',
    number: '88123',
    amount: 88123,
    title: 'Dinner at Nishiki code 88123',
  });
  expect(draft).toMatchObject({ form: 'stop', title: 'Dinner at Nishiki', place: 'Nishiki' });
  expect(draft).toMatchObject({ code: '88123', status: 'booked' });
  for (const field of ['number', 'price']) expect(draft).not.toHaveProperty(field);
});

it('looks up a date by its name instead of trusting a model that counts', () => {
  expect(read('museum on Saturday', { day: label('2027-04-07'), title: 'museum' })).toMatchObject({
    day: '2027-04-10',
  });
});

it('survives an answer that makes no sense', () => {
  const line = 'Dinner with Mia at 7';
  const rules = readSentence(line, context);
  expect(
    combine(line, context, { kind: 9, day: {}, time: 'late', people: 'x', amount: 'a' }, rules),
  ).toEqual({ ...rules, kind: 'meal' });
});

it('describes a trip without dates and one that is very long', () => {
  const { startDay: _, endDay: __, ...open } = context;
  expect(label('2027-04-06', open)).toContain('2027-04-06');
  const long = question('x', { ...context, endDay: '2028-04-10' });
  expect(long.instructions.length).toBeLessThan(12_000);
});

it('gives nothing when no model could read the line', async () => {
  expect(await understand(async () => undefined, 'Dinner', context, undefined)).toBeUndefined();
});

const shared: SentenceContext = {
  ...given,
  people: given.people.map((name) => ({ id: name, name })),
  monthFirst: true,
};
it('asks what the iPhone app asks', () => {
  expect(question('Museum', shared)).toEqual(given.question);
});
// The answers name a day by its date, so that they stay readable.
it.each(given.cases as unknown as [string, Record<string, unknown>, object][])(
  'reads “%s” as the iPhone app does',
  (line, { day, ...answer }, draft) => {
    const picked = given.question.schema.properties.day.enum.find((one) => one.endsWith(`${day}`));
    const rules = readSentence(line, shared);
    expect(combine(line, shared, { ...answer, day: picked ?? day }, rules)).toEqual(draft);
  },
);
