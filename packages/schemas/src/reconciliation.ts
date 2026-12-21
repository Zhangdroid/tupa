import { z } from 'zod';
import { contributions, purchase, type Repayment } from './finance';
import { settlementPreview } from './settlement';

type Snapshot = Parameters<typeof settlementPreview>[0];
const amount = z.int().positive();
const part = z.strictObject({ participant: z.uuidv7(), minor: amount });
export const refundDraft = z.strictObject({
  purchaseId: z.uuidv7(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  minor: amount,
  returnedTo: z.array(part).nonempty(),
  reductions: z.array(part).nonempty(),
});
export type RefundDraft = z.infer<typeof refundDraft>;

// The caller chooses both sides explicitly. No repayment is rewritten by a return.
export function previewRefund(records: Snapshot, draft: RefundDraft) {
  const { purchaseId, currency, minor, returnedTo, reductions } = refundDraft.parse(draft);
  const net = settlementPreview(records).get(currency)?.purchases.get(purchaseId);
  const record = records.find(
    (r) => r.id === purchaseId && r.type === 'tupa.purchase' && !r.deleted,
  );
  if (!record || !net) throw Error('unknown_purchase');
  const original = purchase.parse(record.payload.purchase);
  function check(rows: typeof returnedTo, limits: typeof original.shares) {
    const available = new Map(limits.map((v) => [v.participant, v.minor]));
    let total = 0n;
    for (const { participant, minor: value } of rows) {
      if ((available.get(participant) ?? 0) < value) throw Error('invalid_refund_participant');
      available.delete(participant);
      total += BigInt(value);
    }
    if (total !== BigInt(minor)) throw Error('refund_mismatch');
    return new Map(rows.map((v) => [v.participant, v.minor]));
  }
  const cash = check(returnedTo, contributions(original));
  const savings = check(reductions, original.shares);
  const members = new Map<
    string,
    { spendingDeltaMinor: number; cashDeltaMinor: number; balanceAfterMinor: bigint }
  >();
  for (const [id, balance] of net) {
    const saved = savings.get(id) ?? 0;
    const received = cash.get(id) ?? 0;
    members.set(id, {
      spendingDeltaMinor: saved ? -saved : 0,
      cashDeltaMinor: received,
      balanceAfterMinor: BigInt(balance) + BigInt(saved) - BigInt(received),
    });
  }
  return {
    purchaseId,
    currency,
    originalRevision: record.updatedAt,
    remainingMinor: original.totalMinor - minor,
    members,
  };
}

// Deterministic suggestions within each purchase, never net across unrelated debts.
export function suggestRepayments(records: Snapshot, day: string): Repayment[] {
  z.iso.date().parse(day);
  const summary = settlementPreview(records);
  const suggestions: Repayment[] = [];
  for (const currency of [...summary.keys()].sort()) {
    const { purchases } = summary.get(currency)!;
    for (const purchaseId of [...purchases.keys()].sort()) {
      const remaining = purchases.get(purchaseId)!;
      const ids = [...remaining.keys()].sort();
      const creditors = ids.filter((id) => remaining.get(id)! > 0);
      let i = 0;
      for (const from of ids) {
        let owed = -remaining.get(from)!;
        while (owed > 0) {
          const to = creditors[i];
          if (!to) throw Error('unbalanced_purchase');
          const credit = remaining.get(to)!;
          const minor = Math.min(credit, owed);
          suggestions.push({ purchaseId, day, currency, from, to, minor });
          remaining.set(to, credit - minor);
          if (minor === credit) i++;
          owed -= minor;
        }
      }
    }
  }
  return suggestions;
}
