import { expect, it } from 'vite-plus/test';
import { weightedShares, equalShares } from './finance';
import {
  suggestRepayments,
  previewRefund,
  reconcilePurchases,
  previewRepaymentCorrection,
} from './reconciliation';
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

const reference = { zoneId: base.zoneId, originalRevision: base.updatedAt };
const reversal = {
  ...base,
  id: id(99),
  type: 'tupa.repaymentReversal',
  payload: { reversal: { ...paid.payload.repayment, repaymentId: paid.id } },
};
function line(key: string, minor: number) {
  return { ...reference, key, refund: refund(minor) };
}

it('reconciles cumulative returns against spending, cash, repayments and reversal history', () => {
  const records = [dinner, paid, paid];
  const first = line('first', 4000);
  const second = line('second', 8000);
  const reordered = {
    ...first,
    refund: { ...first.refund, reductions: [...first.refund.reductions].reverse() },
  };
  const input = [second, first, reordered];
  const original = JSON.stringify(input);
  const report = reconcilePurchases(records, input);
  expect(JSON.stringify(input)).toBe(original);
  expect(report.currencies.get('JPY')).toEqual({ spendingMinor: 0n, refundedMinor: 12000n });
  const purchase = report.purchases.get(dinner.id)!;
  expect(purchase.activeRepayments).toEqual([paid.id]);
  expect(purchase.refundKeys).toEqual(['first', 'second']);
  expect(purchase.members.get(id(1))).toEqual({
    paidMinor: 12000n,
    owedMinor: 3000n,
    sentMinor: 0n,
    receivedMinor: 3000n,
    returnedMinor: 12000n,
    reductionMinor: 3000n,
    spendingMinor: 0n,
    cashDeltaMinor: 3000n,
    balanceMinor: -3000n,
  });
  expect(purchase.members.get(id(2))).toMatchObject({
    sentMinor: 3000n,
    cashDeltaMinor: -3000n,
    balanceMinor: 3000n,
  });
  const voided = reconcilePurchases([reversal, ...records, reversal], input).purchases.get(
    dinner.id,
  )!;
  expect(voided.activeRepayments).toEqual([]);
  expect(voided.reversedRepayments.get(paid.id)).toBe(reversal.id);
  expect([...voided.members.values()].every((member) => member.balanceMinor === 0n)).toBe(true);
});

it('rejects a stale or ambiguous return and cumulative over-allocation to either side', () => {
  const first = line('first', 4000);
  for (const invalid of [
    line('first', 8000),
    line('second', 8004),
    { ...first, zoneId: id(200) },
    { ...first, originalRevision: 'changed' },
    { ...first, refund: { ...first.refund, currency: 'EUR' } },
    { ...first, key: 'abc', refund: { ...first.refund, minor: 3000 } },
    {
      ...first,
      key: 'abc',
      refund: {
        ...first.refund,
        reductions: [
          { participant: id(1), minor: 3000 },
          { participant: id(4), minor: 1000 },
        ],
      },
    },
  ])
    expect(() => reconcilePurchases([dinner], [first, invalid])).toThrow();
  const multiple = {
    ...dinner,
    payload: {
      purchase: {
        ...money,
        totalMinor: 12000,
        payers: equalShares(12000, [id(1), id(2)]),
        shares: equalShares(12000, people),
      },
    },
  };
  expect(() => reconcilePurchases([multiple], [first, line('other', 4000)])).toThrow(
    'invalid_refund_participant',
  );
  const different = {
    ...line('second', 4000),
    refund: { ...refund(4000), returnedTo: [{ participant: id(2), minor: 4000 }] },
  };
  expect(
    reconcilePurchases([multiple], [first, different]).purchases.get(dinner.id)?.remainingMinor,
  ).toBe(4000n);
});

it('keeps exact currency totals and rejects mixed snapshots', () => {
  const big = {
    ...dinner,
    payload: {
      purchase: {
        ...money,
        totalMinor: Number.MAX_SAFE_INTEGER,
        payer: id(1),
        shares: equalShares(Number.MAX_SAFE_INTEGER, people),
      },
    },
  };
  const foreign = {
    ...dinner,
    id: id(80),
    payload: { purchase: { ...dinner.payload.purchase, currency: 'USD' } },
  };
  const result = reconcilePurchases([big, { ...big, id: id(81) }, foreign, big]);
  expect(result.currencies.get('JPY')?.spendingMinor).toBe(2n * BigInt(Number.MAX_SAFE_INTEGER));
  expect(result.currencies.get('USD')?.spendingMinor).toBe(12000n);
  expect(() => reconcilePurchases([dinner, { ...foreign, zoneId: id(37) }])).toThrow('mixed_zones');
  expect(() => reconcilePurchases([dinner, { ...dinner, updatedAt: 'later' }])).toThrow(
    'mixed_revisions',
  );
});

it('previews reversal and replacement against every other active transfer without posting', () => {
  const draft = { ...reference, repaymentId: paid.id, reversalDay: day };
  const replacement = { ...paid.payload.repayment, minor: 1500 };
  const result = previewRepaymentCorrection([paid, dinner, paid], { ...draft, replacement });
  expect(result.reversal).toEqual(reversal.payload.reversal);
  expect(result.before.get(id(2))).toBe(0);
  expect(result.afterReversal.get(id(2))).toBe(-3000);
  expect(result.afterCorrection.get(id(2))).toBe(-1500);
  expect(result.afterCorrection.get(id(1))).toBe(7500);
  const other = {
    ...paid,
    id: id(66),
    payload: { repayment: { ...paid.payload.repayment, from: id(3), minor: 2000 } },
  };
  expect(() =>
    previewRepaymentCorrection([paid, dinner, other], {
      ...draft,
      replacement: { ...replacement, from: id(3) },
    }),
  ).toThrow('inconsistent_repayments');
  expect(previewRepaymentCorrection([dinner, paid], draft).afterCorrection).toEqual(
    result.afterReversal,
  );
  expect(() => previewRepaymentCorrection([dinner, paid, reversal], draft)).toThrow(
    'already_reversed',
  );
  for (const invalid of [
    { zoneId: id(88) },
    { originalRevision: 'stale' },
    { reversalDay: '2026-01-01' },
    { replacement: { ...replacement, currency: 'USD' } },
    { replacement: { ...replacement, purchaseId: id(88) } },
    { replacement: { ...replacement, minor: 4000 } },
  ])
    expect(() => previewRepaymentCorrection([paid, dinner], { ...draft, ...invalid })).toThrow();
  expect(paid.payload.repayment.minor).toBe(3000);
});
