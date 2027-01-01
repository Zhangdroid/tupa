import { expect, it } from 'vite-plus/test';
import type { PurchaseRecord } from './model';
import { refundable } from './refund';

const spent = (title: string, totalMinor: number, day: string, more: object = {}) =>
  ({
    id: title,
    locked: false,
    payload: { purchase: { title, totalMinor, day, currency: 'JPY' } },
    ...more,
  }) as unknown as PurchaseRecord;

it('offers the expense that the words name, and only those that are large enough', () => {
  const all = [
    spent('Coffee', 600, '2027-04-06'),
    spent('Hotel Granvia', 40_000, '2027-04-05'),
    spent('Tickets', 9000, '2027-04-07'),
    spent('Settled hotel', 40_000, '2027-04-07', { locked: true }),
  ];
  const names = (name: string, currency = 'JPY') =>
    refundable(all, name, currency, 2000).map(({ id }) => id);
  expect(names('Hotel refund')).toEqual(['Hotel Granvia', 'Tickets']);
  expect(names('Refund')).toEqual(['Tickets', 'Hotel Granvia']);
  expect(names('Refund', 'EUR')).toEqual([]);
  expect(
    refundable([spent('京都酒店', 9000, '2027-04-05'), all[2]!], '酒店退款', 'JPY')[0]?.id,
  ).toBe('京都酒店');
});
