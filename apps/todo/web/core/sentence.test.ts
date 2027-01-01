import { describe, expect, it } from 'vite-plus/test';
import { nextTime } from './repeat';
import { linesOf, readSentence } from './sentence';

// A Thursday.
const context = {
  ...{ today: '2026-12-24', now: '14:00', monthFirst: true },
  trips: [
    { id: 'lisbon', names: ['Weekend in Lisbon', 'Lisbon', '里斯本'] },
    { id: 'kyoto', names: ['京都', 'Kyoto'] },
  ],
};
const read = (line: string) => {
  const { repeat, ...rest } = readSentence(line, context);
  if (!repeat) return rest;
  const { unit, every, days } = repeat;
  return { ...rest, repeat: [every, unit, ...(days ?? [])].join(' ') };
};

describe('a line becomes a thing to do', () => {
  it.each([
    ['Buy milk', { title: 'Buy milk' }],
    [
      'Call the dentist tomorrow at 10',
      { title: 'Call the dentist', day: '2026-12-25', time: '10:00' },
    ],
    ['Call mom at 6', { title: 'Call mom', day: '2026-12-24', time: '18:00' }],
    ['Call mom at 9am', { title: 'Call mom', day: '2026-12-25', time: '09:00' }],
    ['Tax papers by March 3', { title: 'Tax papers', day: '2027-03-03' }],
    ['Return the shoes on Monday', { title: 'Return the shoes', day: '2026-12-28' }],
    ['Return the shoes next Thursday', { title: 'Return the shoes', day: '2026-12-31' }],
    ['Clean the oven this weekend', { title: 'Clean the oven', day: '2026-12-26' }],
    ['Renew the pass in 2 weeks', { title: 'Renew the pass', day: '2027-01-07' }],
    ['Finish the slides tonight', { title: 'Finish the slides', day: '2026-12-24', time: '20:00' }],
    [
      'Water the plants every 3 days',
      { title: 'Water the plants', day: '2026-12-24', repeat: '3 day' },
    ],
    [
      'Take out the trash every Monday and Thursday',
      { title: 'Take out the trash', day: '2026-12-24', repeat: '1 week 1 4' },
    ],
    [
      'Yoga on Tuesdays at 7pm',
      { title: 'Yoga', day: '2026-12-29', time: '19:00', repeat: '1 week 2' },
    ],
    [
      'Stand-up every weekday at 9:30',
      { title: 'Stand-up', day: '2026-12-25', time: '09:30', repeat: '1 week 1 2 3 4 5' },
    ],
    [
      'Pay the rent monthly on the 1st',
      { title: 'Pay the rent', day: '2027-01-01', repeat: '1 month' },
    ],
    [
      'Check the passport a week before the trip',
      { title: 'Check the passport', lead: 7, tripId: 'lisbon' },
    ],
    ['Pack 1 day before Kyoto', { title: 'Pack', lead: 1, tripId: 'kyoto' }],
    ['Book a table in Lisbon', { title: 'Book a table in Lisbon', tripId: 'lisbon' }],
    ['12/30 send the invoice', { title: 'send the invoice', day: '2026-12-30' }],
    // Nothing here says when.
    ['Read 1984', { title: 'Read 1984' }],
    ['Buy 3 days of food', { title: 'Buy 3 days of food' }],
    ['Second opinion', { title: 'Second opinion' }],
    ['Buy an evening dress', { title: 'Buy an evening dress' }],
    ['Ask May about the keys', { title: 'Ask May about the keys' }],
    ['tomorrow', { title: 'tomorrow', day: '2026-12-25' }],
  ])('%s', (line, expected) => expect(read(line)).toEqual(expected));
});

describe('in Chinese', () => {
  it.each([
    ['买牛奶', { title: '买牛奶' }],
    ['明天上午十点给牙医打电话', { title: '给牙医打电话', day: '2026-12-25', time: '10:00' }],
    ['下午三点半开会', { title: '开会', day: '2026-12-24', time: '15:30' }],
    ['下周三交报告', { title: '交报告', day: '2026-12-30' }],
    ['周六早上去跑步', { title: '去跑步', day: '2026-12-26', time: '09:00' }],
    ['3天后还书', { title: '还书', day: '2026-12-27' }],
    ['1月5号交房租', { title: '交房租', day: '2027-01-05' }],
    ['每周一交周报', { title: '交周报', day: '2026-12-28', repeat: '1 week 1' }],
    ['每周一、三、五健身', { title: '健身', day: '2026-12-25', repeat: '1 week 1 3 5' }],
    ['每天晚上10点吃药', { title: '吃药', day: '2026-12-24', time: '22:00', repeat: '1 day' }],
    ['每两周打扫一次', { title: '打扫一次', day: '2026-12-24', repeat: '2 week' }],
    ['每月1号交房租', { title: '交房租', day: '2027-01-01', repeat: '1 month' }],
    [
      '工作日9点站会',
      { title: '站会', day: '2026-12-25', time: '09:00', repeat: '1 week 1 2 3 4 5' },
    ],
    ['出发前一天收拾行李', { title: '收拾行李', lead: 1, tripId: 'lisbon' }],
    ['去京都前三天换日元', { title: '换日元', lead: 3, tripId: 'kyoto' }],
    ['今晚收拾房间', { title: '收拾房间', day: '2026-12-24', time: '20:00' }],
    ['买三个月饼', { title: '买三个月饼' }],
  ])('%s', (line, expected) => expect(read(line)).toEqual(expected));
});

describe('in the other languages', () => {
  it.each([
    ['明日10時に歯医者に電話', { title: '歯医者に電話', day: '2026-12-25', time: '10:00' }],
    ['毎週月曜日にゴミを出す', { title: 'ゴミを出す', day: '2026-12-28', repeat: '1 week 1' }],
    ['出発の3日前にパスポートを確認', { title: 'パスポートを確認', lead: 3, tripId: 'lisbon' }],
    ['내일 오후 3시 치과 전화', { title: '치과 전화', day: '2026-12-25', time: '15:00' }],
    ['매주 월요일 보고서', { title: '보고서', day: '2026-12-28', repeat: '1 week 1' }],
    ['Morgen um 18 Uhr Oma anrufen', { title: 'Oma anrufen', day: '2026-12-25', time: '18:00' }],
    [
      'Jeden Montag Müll rausbringen',
      { title: 'Müll rausbringen', day: '2026-12-28', repeat: '1 week 1' },
    ],
    [
      'Drei Tage vor der Reise Geld wechseln',
      { title: 'Geld wechseln', lead: 3, tripId: 'lisbon' },
    ],
    [
      'Appeler le dentiste demain à 10h30',
      { title: 'Appeler le dentiste', day: '2026-12-25', time: '10:30' },
    ],
    [
      'Sortir les poubelles tous les lundis',
      { title: 'Sortir les poubelles', day: '2026-12-28', repeat: '1 week 1' },
    ],
    [
      'Llamar al dentista mañana a las 10',
      { title: 'Llamar al dentista', day: '2026-12-25', time: '10:00' },
    ],
    [
      'Sacar la basura cada lunes',
      { title: 'Sacar la basura', day: '2026-12-28', repeat: '1 week 1' },
    ],
  ])('%s', (line, expected) => expect(read(line)).toEqual(expected));
});

/** What people really say, and what the first version did not hear. */
describe('everyday words', () => {
  const day = '2026-12-24';
  it.each([
    ['明晚8点和小李吃饭', { title: '和小李吃饭', day: '2026-12-25', time: '20:00' }],
    ['晚8点健身', { title: '健身', day, time: '20:00' }],
    ['明早带伞', { title: '带伞', day: '2026-12-25', time: '09:00' }],
    ['今后早睡', { title: '今后早睡' }],
    ['大后天交作业', { title: '交作业', day: '2026-12-27' }],
    ['月底前交报告', { title: '交报告', day: '2026-12-31' }],
    ['12月31号之前续签护照', { title: '续签护照', day: '2026-12-31' }],
    ['两小时后给妈妈回电话', { title: '给妈妈回电话', day, time: '16:00' }],
    ['半小时后关火', { title: '关火', day, time: '14:30' }],
    ['跑步30分钟', { title: '跑步30分钟' }],
    ['12小时后换药', { title: '换药', day: '2026-12-25', time: '02:00' }],
    ['每周末大扫除', { title: '大扫除', day: '2026-12-26', repeat: '1 week 6' }],
    ['下周末去爬山', { title: '去爬山', day: '2027-01-02' }],
    ['下个月初体检', { title: '体检', day: '2027-01-01' }],
    ['下个月15号体检', { title: '体检', day: '2027-01-15' }],
    ['这个月28号交表', { title: '交表', day: '2026-12-28' }],
    ['买一号电池', { title: '买一号电池' }],
    [
      '周一到周五每天7点起床',
      { title: '起床', day: '2026-12-25', time: '07:00', repeat: '1 week 1 2 3 4 5' },
    ],
    ['提醒我明天给牙医打电话', { title: '给牙医打电话', day: '2026-12-25' }],
    ['出发当天早上带护照', { title: '带护照', lead: 0, tripId: 'lisbon' }],
    ['Call mom in 2 hours', { title: 'Call mom', day, time: '16:00' }],
    ['Laundry in half an hour', { title: 'Laundry', day, time: '14:30' }],
    ['Submit the report by end of month', { title: 'Submit the report', day: '2026-12-31' }],
    ['Meeting next Wed 15:30', { title: 'Meeting', day: '2026-12-30', time: '15:30' }],
    ['Ask if Sat works', { title: 'Ask if Sat works' }],
    [
      'Pay rent on the 1st of every month',
      { title: 'Pay rent', day: '2027-01-01', repeat: '1 month' },
    ],
    ['Trash every other Tuesday', { title: 'Trash', day: '2027-01-05', repeat: '2 week 2' }],
    ['Remind me to call Bob on Tuesday', { title: 'Call Bob', day: '2026-12-29' }],
    ['Zahnarzt in 2 Stunden', { title: 'Zahnarzt', day, time: '16:00' }],
    ['Rapport avant la fin du mois', { title: 'Rapport', day: '2026-12-31' }],
    ['Limpiar cada fin de semana', { title: 'Limpiar', day: '2026-12-26', repeat: '1 week 6' }],
    ['2時間後に電話', { title: '電話', day, time: '16:00' }],
    ['월말까지 보고서', { title: '보고서', day: '2026-12-31' }],
  ])('%s', (line, expected) => expect(read(line)).toEqual(expected));
});

it('takes a pasted list apart', () => {
  expect(linesOf('- [ ] Milk\n* Bread\n\n1. Eggs\n• [x] Tea\n3 apples')).toEqual([
    ...['Milk', 'Bread', 'Eggs', 'Tea', '3 apples'],
  ]);
});

describe('the next time', () => {
  it.each([
    ['every day', { unit: 'day', every: 1, from: '2026-12-01' }, '2026-12-24', '2026-12-25'],
    ['every third day', { unit: 'day', every: 3, from: '2026-12-24' }, '2026-12-28', '2026-12-30'],
    ['a week', { unit: 'week', every: 1, from: '2026-12-24' }, '2026-12-24', '2026-12-31'],
    [
      'work days',
      { unit: 'week', every: 1, days: [1, 2, 3, 4, 5], from: '2026-12-21' },
      '2026-12-25',
      '2026-12-28',
    ],
    [
      'every other week',
      { unit: 'week', every: 2, days: [1, 6], from: '2026-12-21' },
      '2026-12-26',
      '2027-01-04',
    ],
    ['the 31st', { unit: 'month', every: 1, from: '2027-01-31' }, '2027-01-31', '2027-02-28'],
    [
      'the 31st, later',
      { unit: 'month', every: 1, from: '2027-01-31' },
      '2027-02-28',
      '2027-03-31',
    ],
    ['a leap day', { unit: 'year', every: 1, from: '2028-02-29' }, '2028-02-29', '2029-02-28'],
  ] as const)('%s', (_, repeat, after, day) =>
    expect(nextTime({ ...repeat, days: 'days' in repeat ? [...repeat.days] : [] }, after)).toBe(
      day,
    ),
  );
});
