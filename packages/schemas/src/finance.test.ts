import { expect, it } from 'vite-plus/test';
import {
  balances,
  equalShares,
  outstanding,
  personalActivity,
  purchase,
  repayment,
} from './finance';
const first = '01900000-0000-7000-8000-000000000001';
const second = '01900000-0000-7000-8000-000000000002';
const third = '01900000-0000-7000-8000-000000000003';
const fourth = '01900000-0000-7000-8000-000000000004';
const fields = { day: '2026-12-20', currency: 'JPY' };
it('allocates every minor unit independently of input order, even at the safe integer bound', () => {
  const ids = [first, second, third];
  const split = equalShares(100, ids);
  expect(split.map((s) => s.minor)).toEqual([34, 33, 33]);
  expect(equalShares(100, [second, third, first])).toEqual(split);
  expect(() => equalShares(1, [first, first])).toThrow();
  for (const totalMinor of [1, 5, 101, Number.MAX_SAFE_INTEGER]) {
    const shares = equalShares(totalMinor, ids);
    expect(purchase.parse({ ...fields, totalMinor, payer: first, shares }).shares).toEqual(shares);
  }
  for (const totalMinor of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    expect(() => equalShares(totalMinor, ids)).toThrow();
});
it('includes a payer without a share and excludes unrelated participants', () => {
  const p = { ...fields, payer: first, totalMinor: 9, shares: equalShares(9, [second, third]) };
  const view = (viewer: string) => personalActivity('tupa.purchase', { purchase: p }, viewer);
  expect(view(first)).toMatchObject({ spendingMinor: 0, cashDeltaMinor: -9, balanceDeltaMinor: 9 });
  expect(view(second)).toMatchObject({
    spendingMinor: 5,
    cashDeltaMinor: 0,
    balanceDeltaMinor: -5,
  });
  expect(view(fourth)).toBeUndefined();
  const r = repayment.parse({ ...fields, purchaseId: fourth, from: second, to: first, minor: 3 });
  expect(outstanding(fourth, p, second, [r, { ...r, purchaseId: third }])).toBe(2);
  expect(personalActivity('tupa.repayment', { repayment: r }, third)).toBeUndefined();
  expect(personalActivity('tupa.expense', { amount: 9, currency: 'JPY' }, first)).toBeUndefined();
});

it('keeps currencies separate and detects mixed revisions when combining cached results', () => {
  const item = {
    ...fields,
    kind: 'purchase' as const,
    spendingMinor: 10,
    cashDeltaMinor: -20,
    balanceDeltaMinor: 10,
    key: 'meal',
    revision: 'one',
  };
  const payment = {
    ...item,
    key: 'pay',
    kind: 'repayment' as const,
    spendingMinor: 0,
    cashDeltaMinor: 10,
    balanceDeltaMinor: -10,
  };
  const result = balances([item, item, payment, { ...item, currency: 'USD', key: 'another' }]);
  expect(result.get('JPY')).toEqual({
    spendingMinor: 10n,
    cashDeltaMinor: -10n,
    balanceDeltaMinor: 0n,
  });
  expect(result.get('USD')?.balanceDeltaMinor).toBe(10n);
  expect(() => balances([item, { ...item, revision: 'two' }])).toThrow('mixed_revisions');
});

it('nets each contribution against its share before distributing payments', () => {
  const p = purchase.parse({
    ...fields,
    totalMinor: 100,
    shares: equalShares(100, [first, second, third, fourth]),
    payers: [
      { participant: first, minor: 70 },
      { participant: second, minor: 10 },
      { participant: third, minor: 20 },
    ],
  });
  expect(outstanding(first, p, second, [])).toBe(15);
  expect(outstanding(first, p, third, [])).toBe(5);
  expect(personalActivity('tupa.purchase', { purchase: p }, second)).toMatchObject({
    cashDeltaMinor: -10,
    spendingMinor: 25,
    balanceDeltaMinor: -15,
  });
  const payment = { ...fields, purchaseId: first, from: second, to: first, minor: 15 };
  expect(outstanding(first, p, second, [payment])).toBe(0);
  expect(() => outstanding(first, p, second, [payment, payment])).toThrow(
    'inconsistent_repayments',
  );
});
