// Each case names the sentence the user said and the draft the on-device
// model should fill for it. The model is not part of these tests; they check
// what the app does with its draft.

import { z } from 'zod';
import { describe, expect, it } from 'vite-plus/test';

import {
  CAPTURE_INSTRUCTIONS,
  CaptureDraftSchema,
  dateInZone,
  finishExpense,
  localeCurrency,
  resolveCapture,
  type CaptureContext,
  type CaptureDraft,
} from './capture';

/** Paris, late on Monday 3 May 2027 (23:30 local). */
const paris: CaptureContext = {
  members: [{ name: 'Alex' }, { name: 'Mia Chen' }, { name: 'Sam Lee' }],
  me: 'Alex',
  now: new Date('2027-05-03T21:30:00Z'),
  timeZone: 'Europe/Paris',
  currency: 'EUR',
  locale: 'en-US',
  trip: { start: '2027-05-01', end: '2027-05-07' },
};

/** San Diego, 23:30 on Friday 12 February 2027, already the 13th in UTC. */
const sanDiego: CaptureContext = {
  members: [{ name: 'Sam' }, { name: 'Riley' }, { name: 'Noa', aliases: ['Noa-chan'] }],
  me: 'Sam',
  now: new Date('2027-02-13T07:30:00Z'),
  timeZone: 'America/Los_Angeles',
  currency: 'USD',
  locale: 'en-US',
  trip: { start: '2027-02-12', end: '2027-02-16' },
};

/** Shanghai, noon on 2 October 2027. */
const shanghai: CaptureContext = {
  members: [{ name: '张伟' }, { name: '小林 さくら' }, { name: '王芳' }, { name: '王磊' }],
  me: '张伟',
  now: new Date('2027-10-02T04:00:00Z'),
  timeZone: 'Asia/Shanghai',
  currency: 'CNY',
  locale: 'zh-CN',
  trip: { start: '2027-10-01', end: '2027-10-07' },
};

function draft(value: CaptureDraft): CaptureDraft {
  return CaptureDraftSchema.parse(value);
}

function expenseOf(sentence: string, value: CaptureDraft, context: CaptureContext) {
  const result = resolveCapture(draft(value), context);
  if (result.type !== 'expense') throw new Error(`Expected an expense for "${sentence}".`);
  return result;
}

function itemOf(sentence: string, value: CaptureDraft, context: CaptureContext) {
  const result = resolveCapture(draft(value), context);
  if (result.type !== 'item') throw new Error(`Expected an item for "${sentence}".`);
  return result;
}

describe('expenses in English', () => {
  it('"Dinner with Mia at Le Comptoir, 86 euros"', () => {
    const { expense, warnings } = expenseOf(
      'Dinner with Mia at Le Comptoir, 86 euros',
      {
        type: 'expense',
        title: 'Dinner',
        amount: 86,
        currency: 'euros',
        place: 'Le Comptoir',
        people: ['Mia'],
        category: 'food',
      },
      paris,
    );
    expect(expense).toEqual({
      title: 'Dinner',
      amount: 86,
      currency: 'EUR',
      date: '2027-05-03',
      category: 'food',
      merchant: 'Le Comptoir',
      paidBy: 'Alex',
      split: [{ name: 'Alex' }, { name: 'Mia Chen' }],
    });
    expect(warnings).toEqual([]);
    expect(finishExpense(expense).ok).toBe(true);
  });

  it('"Taxi 25" is shared by everyone and paid by me, in the trip currency', () => {
    const { expense, warnings } = expenseOf(
      'Taxi 25',
      { type: 'expense', title: 'Taxi', amount: 25, category: 'transport' },
      paris,
    );
    expect(expense).toMatchObject({ currency: 'EUR', paidBy: 'Alex' });
    expect(expense.split).toEqual([{ name: 'Alex' }, { name: 'Mia Chen' }, { name: 'Sam Lee' }]);
    expect(warnings).toEqual([]);
  });

  it('"Mia paid 40 for the museum" is paid by Mia and shared by everyone', () => {
    const { expense } = expenseOf(
      'Mia paid 40 for the museum',
      { type: 'expense', title: 'Museum', amount: 40, payer: 'Mia', category: 'activities' },
      paris,
    );
    expect(expense.paidBy).toBe('Mia Chen');
    expect(expense.split).toHaveLength(3);
  });

  it('"Coffee with Jordan, 9 euros" keeps an unknown name and warns', () => {
    const { expense, warnings } = expenseOf(
      'Coffee with Jordan, 9 euros',
      { type: 'expense', title: 'Coffee', amount: 9, currency: 'euros', people: ['Jordan'] },
      paris,
    );
    expect(expense.split).toEqual([{ name: 'Alex' }, { name: 'Jordan' }]);
    expect(warnings).toEqual([{ code: 'unknown-person', field: 'split', name: 'Jordan' }]);
  });

  it('"Lunch with Sam, 30" warns when two members could be Sam', () => {
    const twoSams = { ...paris, members: [...paris.members, { name: 'Sam Park' }] };
    const { warnings } = expenseOf(
      'Lunch with Sam, 30',
      { type: 'expense', title: 'Lunch', amount: 30, people: ['Sam'] },
      twoSams,
    );
    expect(warnings).toEqual([
      {
        code: 'ambiguous-person',
        field: 'split',
        name: 'Sam',
        candidates: ['Sam Lee', 'Sam Park'],
      },
    ]);
  });

  it('matches an alias', () => {
    const { expense } = expenseOf(
      'Noa-chan paid 12 for ice cream',
      { type: 'expense', title: 'Ice cream', amount: 12, payer: 'noa-chan' },
      sanDiego,
    );
    expect(expense.paidBy).toBe('Noa');
  });

  it('"$20 parking" means the trip\'s dollars, or warns which dollars it guessed', () => {
    const parking: CaptureDraft = { type: 'expense', title: 'Parking', amount: 20, currency: '$' };
    expect(expenseOf('$20 parking', parking, sanDiego)).toMatchObject({
      expense: { currency: 'USD' },
      warnings: [],
    });
    expect(expenseOf('$20 parking', parking, paris)).toMatchObject({
      expense: { currency: 'USD' },
      warnings: [{ code: 'currency-ambiguous', said: '$', currency: 'USD' }],
    });
  });

  it('"Ate ramen yesterday, 1200 yen"', () => {
    const { expense, warnings } = expenseOf(
      'Ate ramen yesterday, 1200 yen',
      { type: 'expense', title: 'Ramen', amount: 1200, currency: 'yen', day: 'yesterday' },
      paris,
    );
    expect(expense).toMatchObject({ currency: 'JPY', date: '2027-05-02' });
    expect(warnings).toEqual([]);
  });

  it('"Parking on Wednesday, 18" means the last Wednesday, and warns it is before the trip', () => {
    const { expense, warnings } = expenseOf(
      'Parking on Wednesday, 18',
      { type: 'expense', title: 'Parking', amount: 18, day: 'wednesday' },
      sanDiego,
    );
    expect(expense.date).toBe('2027-02-10');
    expect(warnings).toEqual([{ code: 'date-outside-trip', date: '2027-02-10' }]);
  });

  it('"Hotel deposit 300 on 03-02" takes the year and warns it is outside the trip', () => {
    const { expense, warnings } = expenseOf(
      'Hotel deposit 300 on 03-02',
      { type: 'expense', title: 'Hotel deposit', amount: 300, date: '03-02' },
      paris,
    );
    expect(expense.date).toBe('2027-03-02');
    expect(warnings).toEqual([{ code: 'date-outside-trip', date: '2027-03-02' }]);
  });

  it('"Souvenirs" without an amount asks for one before it can be saved', () => {
    const { expense, warnings } = expenseOf(
      'Souvenirs',
      { type: 'expense', title: 'Souvenirs', category: 'shopping' },
      paris,
    );
    expect(expense.amount).toBeUndefined();
    expect(warnings).toEqual([{ code: 'amount-missing' }]);
    expect(finishExpense(expense)).toMatchObject({ ok: false, issues: [{ path: 'amount' }] });
    expect(finishExpense({ ...expense, amount: 35 }).ok).toBe(true);
  });
});

describe('plans and ideas in English', () => {
  it('"Add whale watching tomorrow morning" uses the trip\'s day, not UTC\'s', () => {
    const { item, idea, warnings } = itemOf(
      'Add whale watching tomorrow morning',
      { type: 'plan', title: 'Whale watching', day: 'tomorrow', timeOfDay: 'morning' },
      sanDiego,
    );
    expect(item).toEqual({
      kind: 'activity',
      title: 'Whale watching',
      start: '2027-02-13',
      timeOfDay: 'morning',
      status: 'planned',
    });
    expect(idea).toBe(false);
    expect(warnings).toEqual([]);
  });

  it('"Dinner at Hodad\'s tonight"', () => {
    const { item } = itemOf(
      "Dinner at Hodad's tonight",
      { type: 'plan', title: 'Dinner', place: "Hodad's", day: 'tonight', itemKind: 'restaurant' },
      sanDiego,
    );
    expect(item).toMatchObject({
      kind: 'restaurant',
      start: '2027-02-12',
      timeOfDay: 'evening',
      place: { name: "Hodad's" },
    });
  });

  it('"Zoo on Sunday at 9:30, tickets $70" means the next Sunday, with a price', () => {
    const { item } = itemOf(
      'Zoo on Sunday at 9:30, tickets $70',
      {
        type: 'plan',
        title: 'Zoo',
        day: 'sunday',
        time: '09:30',
        amount: 70,
        currency: '$',
        timeOfDay: 'morning',
      },
      sanDiego,
    );
    expect(item).toEqual({
      kind: 'activity',
      title: 'Zoo',
      start: '2027-02-14T09:30',
      status: 'planned',
      price: { amount: 70, currency: 'USD' },
    });
  });

  it('"Whale watching some time" is an idea', () => {
    const { item, idea, warnings } = itemOf(
      'Whale watching some time',
      { type: 'idea', title: 'Whale watching' },
      sanDiego,
    );
    expect(item).toEqual({ kind: 'activity', title: 'Whale watching' });
    expect(idea).toBe(true);
    expect(warnings).toEqual([]);
  });

  it('a plan with no day becomes an idea, with a warning', () => {
    const { idea, warnings } = itemOf('Plan the zoo', { type: 'plan', title: 'Zoo' }, sanDiego);
    expect(idea).toBe(true);
    expect(warnings).toEqual([{ code: 'no-day', title: 'Zoo' }]);
  });
});

describe('Chinese sentences', () => {
  it('“和小林吃晚饭，120块” matches 小林 さくら and reads 块 as yuan', () => {
    const { expense, warnings } = expenseOf(
      '和小林吃晚饭，120块',
      {
        type: 'expense',
        title: '晚饭',
        amount: 120,
        currency: '块',
        people: ['小林'],
        category: 'food',
      },
      shanghai,
    );
    expect(expense).toMatchObject({
      title: '晚饭',
      amount: 120,
      currency: 'CNY',
      date: '2027-10-02',
      paidBy: '张伟',
      split: [{ name: '张伟' }, { name: '小林 さくら' }],
    });
    expect(warnings).toEqual([]);
  });

  it('“我付了门票 200” is paid by me and shared by everyone', () => {
    const { expense } = expenseOf(
      '我付了门票 200',
      { type: 'expense', title: '门票', amount: 200, payer: '我', category: 'activities' },
      shanghai,
    );
    expect(expense.paidBy).toBe('张伟');
    expect(expense.split).toHaveLength(4);
  });

  it('“王付了出租车 45 元” warns that 王 could be two people', () => {
    const { warnings } = expenseOf(
      '王付了出租车 45 元',
      { type: 'expense', title: '出租车', amount: 45, currency: '元', payer: '王' },
      shanghai,
    );
    expect(warnings).toEqual([
      { code: 'ambiguous-person', field: 'payer', name: '王', candidates: ['王芳', '王磊'] },
    ]);
  });

  it("“停车 50” with no trip currency takes the locale's, with a warning", () => {
    const taipei = { ...shanghai, currency: undefined, locale: 'zh-TW' };
    const { expense, warnings } = expenseOf(
      '停车 50',
      { type: 'expense', title: '停车', amount: 50 },
      taipei,
    );
    expect(expense.currency).toBe('TWD');
    expect(warnings).toEqual([{ code: 'currency-assumed', currency: 'TWD' }]);
  });

  it('“明天下午去外滩” is a plan for tomorrow afternoon', () => {
    const { item, idea } = itemOf(
      '明天下午去外滩',
      { type: 'plan', title: '去外滩', day: 'tomorrow', timeOfDay: 'afternoon' },
      shanghai,
    );
    expect(item).toMatchObject({ start: '2027-10-03', timeOfDay: 'afternoon', status: 'planned' });
    expect(idea).toBe(false);
  });

  it('“有空去看鲸鱼” is an idea', () => {
    const { idea } = itemOf('有空去看鲸鱼', { type: 'idea', title: '看鲸鱼' }, shanghai);
    expect(idea).toBe(true);
  });
});

describe('currencies', () => {
  it.each([
    ['€', 'EUR'],
    ['EUR', 'EUR'],
    ['chf', 'CHF'],
    ['£', 'GBP'],
    ['欧元', 'EUR'],
    ['日元', 'JPY'],
    ['NT$', 'TWD'],
    ['港币', 'HKD'],
    ['원', 'KRW'],
  ])('reads %s as %s', (said, currency) => {
    const { expense, warnings } = expenseOf(
      said,
      { type: 'expense', title: 'x', amount: 1, currency: said },
      paris,
    );
    expect(expense.currency).toBe(currency);
    expect(warnings).toEqual([]);
  });

  it("reads ¥ as the trip's yen or yuan, else guesses from the locale", () => {
    const yen: CaptureDraft = { type: 'expense', title: 'x', amount: 1, currency: '¥' };
    expect(expenseOf('¥', yen, { ...paris, currency: 'JPY' }).expense.currency).toBe('JPY');
    expect(expenseOf('¥', yen, { ...paris, currency: undefined, locale: 'zh-CN' })).toMatchObject({
      expense: { currency: 'CNY' },
      warnings: [{ code: 'currency-ambiguous', said: '¥', currency: 'CNY' }],
    });
  });

  it('falls back to the trip currency for a word it does not know, with a warning', () => {
    const { expense, warnings } = expenseOf(
      'pesos',
      { type: 'expense', title: 'x', amount: 1, currency: 'pesos' },
      paris,
    );
    expect(expense.currency).toBe('EUR');
    expect(warnings).toEqual([{ code: 'currency-unknown', said: 'pesos', currency: 'EUR' }]);
  });

  it.each([
    ['en-GB', 'GBP'],
    ['en', 'USD'],
    ['zh-Hant', 'TWD'],
    ['zh-Hans-CN', 'CNY'],
    ['ja', 'JPY'],
    ['fr-CA', 'CAD'],
    ['de', 'EUR'],
    ['xx', 'USD'],
    [undefined, 'USD'],
  ])('takes %s to mean %s', (locale, currency) => {
    expect(localeCurrency(locale)).toBe(currency);
  });
});

describe('dateInZone', () => {
  it('gives the calendar date where the trip is', () => {
    const instant = new Date('2027-02-13T07:30:00Z');
    expect(dateInZone(instant, 'America/Los_Angeles')).toBe('2027-02-12');
    expect(dateInZone(instant, 'Asia/Tokyo')).toBe('2027-02-13');
  });
});

describe('the on-device model contract', () => {
  it('keeps the schema and instructions small enough for a 4K context', () => {
    const schema = JSON.stringify(z.toJSONSchema(CaptureDraftSchema));
    expect(schema.length).toBeLessThan(3000);
    expect(CAPTURE_INSTRUCTIONS.length).toBeLessThan(1200);
  });

  it('rejects fields the model makes up', () => {
    expect(CaptureDraftSchema.safeParse({ type: 'expense', title: 'x', tip: 2 }).success).toBe(
      false,
    );
  });
});
