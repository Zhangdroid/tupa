import type { AppStanding, Now } from '@tupa/app-web/standing';
import type { CloudRecord, Payload } from '@tupa/schemas';
import { expect, it } from 'vite-plus/test';
import type { Messages } from './messages/en';

const apps = import.meta.glob<AppStanding>('../../../*/web/core/standing.ts', {
  import: 'standing',
  eager: true,
});
const id = (index: number) => `019b0000-0000-7000-8000-${String(index).padStart(12, '0')}`;
const record = (index: number, type: string, payload: Payload, zone = 1): CloudRecord => ({
  ...{ id: id(index), zoneId: id(zone), type, payload },
  ...{ createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z' },
  ...{ deleted: false, clocks: {}, schemaVersion: 1, updatedBy: 'test' },
});
const now: Now = {
  ...{
    day: '2026-12-24',
    clock: '18:30',
    weekStart: 1,
    user: { id: id(9), name: 'Alex' },
    zones: {},
  },
  count: (type) => ({ 'tupa.photo': 38, 'tupa.video': 1 })[type] ?? 0,
  currency: { chosen: undefined, usual: 'EUR' },
  ratesFor: async () => () => (currency) => (currency === 'JPY' ? 0.005 : undefined),
};
const say = (app: string, ...records: CloudRecord[]) =>
  apps[`../../../${app}/web/core/standing.ts`]!.read(records, now);

it('says nothing for an app that has nothing', async () => {
  for (const app of ['todo', 'money', 'people', 'note', 'book', 'clip', 'habits'])
    expect(await say(app), app).toBeUndefined();
});

it('counts what is to do today and what is late', async () => {
  const task = (index: number, due: string, done = false) =>
    record(index, 'tupa.task', { title: `Task ${index}`, due, done });
  const tasks = [task(1, '2026-12-24'), task(2, '2026-12-20'), task(3, '2026-12-30')];
  expect(await say('todo', ...tasks)).toMatchObject({ say: 'open', count: 2, late: 1 });
});

it('adds up the month in the currency of the person, with the own part of a trip', async () => {
  const spent = (index: number, day: string, amount: number) =>
    record(index, 'app.money.entry', { title: 'Coffee', amount, currency: 'EUR', day });
  const trip = [
    record(20, 'tupa.trip', { title: 'Kyoto', tripV1: { startDay: '2026-12-23' } }, 2),
    record(21, 'tupa.participant', { name: 'Me' }, 2),
    record(23, 'tupa.participant', { name: 'Mia' }, 2),
    record(
      22,
      'tupa.purchase',
      {
        purchase: {
          day: '2026-12-23',
          currency: 'JPY',
          totalMinor: 4000,
          payer: id(21),
          shares: [
            { participant: id(21), minor: 2000 },
            { participant: id(23), minor: 2000 },
          ],
        },
      },
      2,
    ),
  ];
  expect(await say('money', spent(1, '2026-12-02', 4), spent(2, '2026-11-02', 9), ...trip)).toEqual(
    { say: 'spent', minor: 1400, currency: 'EUR' },
  );
  const unreadable = record(24, 'tupa.purchase', { purchase: null }, 2);
  expect(await say('money', ...trip, unreadable)).toEqual({
    say: 'spent',
    minor: 1000,
    currency: 'EUR',
  });
});

it('names the next birthday, the note written last and the pictures', async () => {
  const mia = record(1, 'tupa.person', { name: 'Mia', birthday: '1993-12-29' });
  expect(await say('people', mia)).toEqual({ say: 'day', names: ['Mia'], years: 33, left: 5 });
  const note = record(1, 'tupa.note', { title: 'Before we fly home', content: 'Keys' });
  expect(await say('note', note)).toMatchObject({ say: 'written', title: 'Before we fly home' });
  expect(await say('photos')).toEqual({ say: 'pictures', count: 39 });
});

it('says which habits are left, and how the last days went', async () => {
  const run = record(1, 'app.habits.habit', { title: 'Run', from: '2026-12-20', rhythms: [] });
  const month = (days: Payload) =>
    record(2, 'app.habits.month', { habitId: id(1), month: '2026-12', ...days });
  const kept = { '2026-12-21': { count: 1 }, '2026-12-23': { count: 1 } };
  expect(await say('habits', run, month(kept))).toEqual({
    ...{ say: 'habits', left: 1, done: 2, of: 4 },
  });
  expect(await say('habits', run, month({ ...kept, '2026-12-24': { count: 1 } }))).toEqual({
    say: 'habits',
    left: 0,
    done: 3,
    of: 5,
  });
});

it('counts a single picture in every language', async () => {
  const pages = import.meta.glob<{ default: Messages }>('./messages/*.ts', { eager: true });
  const say = (count: string) =>
    Object.values(pages).map((page) => page.default.standing.pictures(count));
  expect(say('1').join(' ')).not.toMatch(/photos|Fotos|fotos/);
  expect(say('2').join(' ')).toMatch(/2 photos and videos/);
});
