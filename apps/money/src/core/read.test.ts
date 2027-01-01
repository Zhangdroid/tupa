import { describe, expect, it } from 'vite-plus/test';
import type { Entry } from './model';
import { type Context, guessKind, readLine, readLines } from './read';

// A Thursday.
const context: Context = { today: '2026-12-10', currency: 'USD', monthFirst: true, entries: [] };
const read = (line: string, more: Partial<Context> = {}) => {
  const { title, minor, currency, day, kind, repeat } = readLine(line, { ...context, ...more });
  return [title, minor, currency, day, kind, repeat];
};
const no = undefined;

describe('one line', () => {
  it.each([
    ['Coffee 4.50', ['Coffee', 450, 'USD', no, 'food', no]],
    ['4.50', ['', 450, 'USD', no, no, no]],
    ['Coffee', ['Coffee', no, no, no, 'food', no]],
    ['$12 lunch yesterday', ['Lunch', 1200, 'USD', '2026-12-09', 'food', no]],
    [
      'I spent 32.50 on groceries on Monday',
      ['Groceries', 3250, 'USD', '2026-12-07', 'groceries', no],
    ],
    ['Rent 1,450 every month', ['Rent', 145_000, 'USD', no, 'home', 'month']],
    ['7-Eleven 12.50', ['7-Eleven', 1250, 'USD', no, no, no]],
    ['2 coffees 9', ['2 coffees', 900, 'USD', no, 'food', no]],
    ['Gas bill 60', ['Gas bill', 6000, 'USD', no, 'home', no]],
    ['Pancakes 9', ['Pancakes', 900, 'USD', no, 'food', no]],
    ['Gas 40', ['Gas', 4000, 'USD', no, 'transport', no]],
    ['Movie Dec 3 $30', ['Movie', 3000, 'USD', '2026-12-03', 'fun', no]],
    ['Shoes 12/3 80', ['Shoes', 8000, 'USD', '2026-12-03', 'shopping', no]],
    ['Tea 3 euros', ['Tea', 300, 'EUR', no, 'food', no]],
    ['Museum €18', ['Museum', 1800, 'EUR', no, 'fun', no]],
    ['Dentist on the 5th 85', ['Dentist', 8500, 'USD', '2026-12-05', 'health', no]],
    ['Dinner Dec 24 50', ['Dinner', 5000, 'USD', '2025-12-24', 'food', no]],
    ['Spotify 11.99 monthly', ['Spotify', 1199, 'USD', no, 'plans', 'month']],
    ['The Last of Us 40', ['The Last of Us', 4000, 'USD', no, no, no]],
  ])('%s', (line, expected) => expect(read(line)).toEqual(expected));

  it.each([
    ['咖啡18', ['咖啡', 1800, 'CNY', no, 'food', no]],
    ['昨天打车花了32块5', ['打车', 3250, 'CNY', '2026-12-09', 'transport', no]],
    ['每月房租4200', ['房租', 420_000, 'CNY', no, 'home', 'month']],
    ['12月3号火锅186元', ['火锅', 18_600, 'CNY', '2026-12-03', 'food', no]],
    ['上周五看电影 80', ['看电影', 8000, 'CNY', no, 'fun', no]],
    ['周三午饭35', ['午饭', 3500, 'CNY', '2026-12-09', 'food', no]],
    ['前天超市买菜 126.5', ['超市买菜', 12_650, 'CNY', '2026-12-08', 'groceries', no]],
    ['装修3万', ['装修', 3_000_000, 'CNY', no, no, no]],
    ['ラーメン 900円', ['ラーメン', 900, 'JPY', no, 'food', no]],
  ])('%s', (line, expected) => {
    const found = read(line, { currency: 'CNY' });
    if (line.startsWith('上周五')) found[3] = no;
    expect(found).toEqual(expected);
  });

  it.each([
    ['Kaffee gestern 3,50 €', ['Kaffee', 350, 'EUR', '2026-12-09', 'food', no]],
    ['Miete 850 jeden Monat', ['Miete', 85_000, 'EUR', no, 'home', 'month']],
    ['Café 2,40 €', ['Café', 240, 'EUR', no, 'food', no]],
    ['Boulangerie avant-hier 6,20', ['Boulangerie', 620, 'EUR', '2026-12-08', 'food', no]],
    ['Zapatos 3/12 59,90 €', ['Zapatos', 5990, 'EUR', '2026-12-03', 'shopping', no]],
    ['Cena el lunes 24 euros', ['Cena', 2400, 'EUR', '2026-12-07', 'food', no]],
  ])('%s', (line, expected) =>
    expect(read(line, { currency: 'EUR', monthFirst: false })).toEqual(expected),
  );
});

describe('several in one line', () => {
  const all = (line: string, currency = 'USD') =>
    readLines(line, { ...context, currency }).map(({ title, minor, day }) =>
      [title, minor, day].filter((one) => one !== undefined),
    );
  it.each([
    [
      'Coffee 4.50, lunch 12',
      [
        ['Coffee', 450],
        ['Lunch', 1200],
      ],
    ],
    [
      'Coffee 4.50 and lunch 12',
      [
        ['Coffee', 450],
        ['Lunch', 1200],
      ],
    ],
    [
      'Coffee $4.50 lunch $12',
      [
        ['Coffee', 450],
        ['Lunch', 1200],
      ],
    ],
    [
      '$4.50 coffee $12 lunch',
      [
        ['Coffee', 450],
        ['Lunch', 1200],
      ],
    ],
    [
      'Yesterday coffee 4, taxi 18; today lunch 12',
      [
        ['Coffee', 400, '2026-12-09'],
        ['Taxi', 1800, '2026-12-09'],
        ['Lunch', 1200, '2026-12-10'],
      ],
    ],
    [
      'Pizza 12, 3 beers 15',
      [
        ['Pizza', 1200],
        ['3 beers', 1500],
      ],
    ],
    // These are one.
    ['Rent 1,450', [['Rent', 145_000]]],
    ['Dinner with 3 friends, 45', [['Dinner with 3 friends', 4500]]],
    ['Fish and chips 12', [['Fish and chips', 1200]]],
    ['Bread, milk and eggs 14', [['Bread, milk and eggs', 1400]]],
    ['Dinner $80 with Theo', [['Dinner with Theo', 8000]]],
    ['Coffee 4.50, lunch', [['Coffee lunch', 450]]],
  ])('%s', (line, expected) => expect(all(line)).toEqual(expected));
  it.each([
    [
      '咖啡 18，午饭 45',
      [
        ['咖啡', 1800],
        ['午饭', 4500],
      ],
    ],
    [
      '咖啡18、午饭45、地铁6',
      [
        ['咖啡', 1800],
        ['午饭', 4500],
        ['地铁', 600],
      ],
    ],
    [
      '咖啡18块午饭45块地铁6块',
      [
        ['咖啡', 1800],
        ['午饭', 4500],
        ['地铁', 600],
      ],
    ],
    ['昨天打车花了32块5', [['打车', 3250, '2026-12-09']]],
    ['12月3号和小林吃火锅186', [['和小林吃火锅', 18_600, '2026-12-03']]],
    [
      '昨天买菜62块，水果 30',
      [
        ['买菜', 6200, '2026-12-09'],
        ['水果', 3000, '2026-12-09'],
      ],
    ],
  ])('%s', (line, expected) => expect(all(line, 'CNY')).toEqual(expected));
  it('knows commas in German amounts', () =>
    expect(all('Kaffee 3,50, Brot 4,20', 'EUR')).toEqual([
      ['Kaffee', 350],
      ['Brot', 420],
    ]));
});

describe('the category', () => {
  const past = (kind: Entry['kind'], id: string): Entry => ({
    ...{ id, zoneId: 'z', title: 'Corner shop', minor: 1, back: 0, currency: 'USD' },
    ...{ day: `2026-12-0${id}`, kind, except: [], sample: false },
  });
  it('is what the same words were most often', () => {
    const entries = [past('food', '1'), past('food', '2'), past('gifts', '3')];
    expect(guessKind('corner shop', entries)).toBe('food');
    expect(guessKind('corner shop', entries.slice(1))).toBe('gifts');
  });
});
