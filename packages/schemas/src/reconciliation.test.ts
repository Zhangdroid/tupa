import { expect, it } from 'vite-plus/test';
import { weightedShares, equalShares } from './finance';
import { suggestRepayments, previewRefund } from './reconciliation';
import { settlementPreview } from './settlement';

const id = (n: number) => '01900000-0000-7000-8000-' + String(n).padStart(12, '0');
const people = [1, 2, 3, 4].map(id);
const day = '2026-12-20';
const base = { zoneId: id(20), updatedAt: 'revision-1', deleted: false };
const money = { currency: 'JPY', day };
const dinner = {
  ...base,
  id: id(10),
  type: 'tupa.purchase',
  payload: {
    purchase: {
      ...money,
      totalMinor: 12000,
      payer: id(1),
      shares: equalShares(12000, people),
    },
  },
};
const paid = {
  ...base,
  id: id(11),
  type: 'tupa.repayment',
  payload: {
    repayment: {
      ...money,
      purchaseId: dinner.id,
      from: id(2),
      to: id(1),
      minor: 3000,
    },
  },
};
function refund(minor: number) {
  return {
    purchaseId: dinner.id,
    currency: 'JPY',
    minor,
    returnedTo: [{ participant: id(1), minor }],
    reductions: equalShares(minor, people),
  };
}
it('accounts for partial and full returns without treating a refund as income or forgetting a repayment', () => {
  const draft = previewRefund([dinner, paid], refund(4000));
  expect(draft.remainingMinor).toBe(8000);
  expect(draft.members.get(id(1))).toEqual({
    cashDeltaMinor: 4000,
    spendingDeltaMinor: -1000,
    balanceAfterMinor: 3000n,
  });
  expect(draft.members.get(id(2))?.balanceAfterMinor).toBe(1000n);
  expect(draft.members.get(id(3))?.balanceAfterMinor).toBe(-2000n);
  const full = previewRefund([paid, dinner], refund(12000));
  expect(full.remainingMinor).toBe(0);
  expect(full.members.get(id(1))?.balanceAfterMinor).toBe(-3000n);
  expect(full.members.get(id(2))?.balanceAfterMinor).toBe(3000n);
  expect(suggestRepayments([paid, dinner], day)).toEqual(
    [3, 4].map((n) => ({ ...paid.payload.repayment, from: id(n) })),
  );
  for (const changed of [
    { currency: 'USD' },
    { minor: 11000 },
    { returnedTo: [{ participant: id(2), minor: 12000 }] },
    { reductions: Array(4).fill({ participant: id(1), minor: 3000 }) },
  ])
    expect(() => previewRefund([dinner], { ...refund(12000), ...changed })).toThrow();
});
it('settles seeded multi-payer splits, retries and full refunds exactly across currencies', () => {
  let seed = 42;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const ids = Array.from({ length: 10 }, (_, i) => id(i + 1));
  for (let i = 0; i < 300; i++) {
    const totalMinor = i % 10 === 0 ? Number.MAX_SAFE_INTEGER : next() + 1;
    const split = () =>
      weightedShares(
        totalMinor,
        ids.map((participant) => ({ participant, weight: next() % 100 })),
      );
    const shares = split();
    const payers = split().filter((v) => v.minor > 0);
    const currency = ['JPY', 'USD', 'EUR'][i % 3]!;
    const purchase = { day, currency, totalMinor, shares, payers };
    const bill = { ...dinner, id: id(30), payload: { purchase } };
    const suggested = suggestRepayments([bill, bill], day);
    const net = new Map(ids.map((member) => [member, 0n]));
    for (const row of payers) net.set(row.participant, BigInt(row.minor));
    for (const row of shares)
      net.set(row.participant, net.get(row.participant)! - BigInt(row.minor));
    const transfers = suggested.map((repayment, j) => {
      expect(repayment.currency).toBe(currency);
      expect(repayment.purchaseId).toBe(bill.id);
      const { from, to, minor } = repayment;
      expect(minor).toBeGreaterThan(0);
      expect(net.get(to)! >= BigInt(minor) && net.get(from)! <= -BigInt(minor)).toBe(true);
      net.set(to, net.get(to)! - BigInt(minor));
      net.set(from, net.get(from)! + BigInt(minor));
      return { ...paid, id: id(40 + j), payload: { repayment } };
    });
    expect([...net.values()].every((v) => v === 0n)).toBe(true);
    const complete = [...transfers, bill, ...transfers];
    expect(suggestRepayments(complete, day)).toEqual([]);
    expect(settlementPreview(complete).get(currency)?.spendingMinor).toBe(BigInt(totalMinor));
    const result = previewRefund(complete, {
      currency,
      purchaseId: bill.id,
      minor: totalMinor,
      returnedTo: payers,
      reductions: shares.filter((s) => s.minor > 0),
    });
    expect([...result.members.values()].reduce((n, r) => n + r.balanceAfterMinor, 0n)).toBe(0n);
  }
});
