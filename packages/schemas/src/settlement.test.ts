import { expect, it } from 'vite-plus/test';
import { equalShares } from './finance';
import { settlementPreview } from './settlement';

const id = (n: number) => '01900000-0000-7000-8000-' + String(n).padStart(12, '0');
const a = id(1),
  b = id(2);
const base = { zoneId: id(3), updatedAt: 'rev1', deleted: false };
const values = { day: '2026-12-20', currency: 'JPY' };
function meal(n: number, payer = a, currency = 'JPY', totalMinor = 12000) {
  const purchase = {
    ...values,
    currency,
    totalMinor,
    payer,
    shares: equalShares(totalMinor, [a, b, id(4), id(5)]),
  };
  return { ...base, id: id(n), type: 'tupa.purchase', payload: { purchase } };
}
const dinner = meal(6);
const repayment = { ...values, purchaseId: dinner.id, from: b, to: a, minor: 3000 };
const paid = { ...base, id: id(7), type: 'tupa.repayment', payload: { repayment } };
const reversal = { ...repayment, repaymentId: paid.id };
const voided = { ...base, id: id(8), type: 'tupa.repaymentReversal', payload: { reversal } };

it('keeps each open obligation when the same person owes and is owed, separately per currency', () => {
  const result = settlementPreview([
    paid,
    dinner,
    meal(9, b),
    meal(10, b, 'USD', 100),
    dinner,
    paid,
    { ...meal(11), deleted: true },
  ]);
  const jpy = result.get('JPY')!;
  expect(jpy.spendingMinor).toBe(24000n);
  expect(jpy.members.get(a)).toEqual({
    receivableMinor: 6000n,
    payableMinor: 3000n,
    netMinor: 3000n,
  });
  expect(jpy.purchases.get(dinner.id)?.get(b)).toBe(0);
  expect(jpy.purchases.size).toBe(2);
  expect([...jpy.members.values()].reduce((sum, m) => sum + m.netMinor, 0n)).toBe(0n);
  expect(result.get('USD')?.members.get(a)?.netMinor).toBe(-25n);
});

it('handles corrections and replacements in any order and sums above the safe integer limit', () => {
  const corrected = settlementPreview([voided, dinner, paid, voided]);
  expect(corrected.get('JPY')?.members.get(a)?.netMinor).toBe(9000n);
  const replaced = settlementPreview([{ ...paid, id: id(11) }, voided, dinner, paid]);
  expect(replaced.get('JPY')?.members.get(a)?.netMinor).toBe(6000n);
  const large = meal(12, a, 'EUR', Number.MAX_SAFE_INTEGER);
  const summary = settlementPreview([large, { ...large, id: id(13) }]).get('EUR')!;
  expect(summary.spendingMinor).toBe(2n * BigInt(Number.MAX_SAFE_INTEGER));
  expect(summary.members.get(a)?.netMinor).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
});

it('rejects mixed snapshots, dangling references, invalid reversals and overpayments', () => {
  expect(() => settlementPreview([dinner, { ...paid, zoneId: id(19) }])).toThrow('mixed_zones');
  expect(() => settlementPreview([dinner, meal(6, b)])).toThrow('mixed_revisions');
  expect(() => settlementPreview([dinner, { ...dinner, updatedAt: 'rev2' }])).toThrow(
    'mixed_revisions',
  );
  expect(() => settlementPreview([paid])).toThrow('invalid_purchase');
  expect(() => settlementPreview([meal(6, a, 'USD'), paid])).toThrow('invalid_purchase');
  expect(() => settlementPreview([dinner, voided])).toThrow('invalid_reversal');
  expect(() =>
    settlementPreview([
      dinner,
      paid,
      { ...voided, payload: { reversal: { ...reversal, minor: 1 } } },
    ]),
  ).toThrow('invalid_reversal');
  expect(() => settlementPreview([dinner, paid, voided, { ...voided, id: id(14) }])).toThrow(
    'already_reversed',
  );
  expect(() => settlementPreview([dinner, paid, { ...paid, id: id(15) }])).toThrow(
    'inconsistent_repayments',
  );
});
