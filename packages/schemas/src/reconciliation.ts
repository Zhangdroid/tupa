import { z } from 'zod';
import {
  contributions,
  purchase,
  repayment,
  reversal,
  positions,
  matchesReversal,
  type Repayment,
} from './finance';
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

const reference = z.strictObject({
  zoneId: z.uuidv7(),
  originalRevision: z.string().min(1),
});
const refundLine = reference.extend({
  key: z.string().min(1).max(256),
  refund: refundDraft,
});
export type RefundLine = z.infer<typeof refundLine>;

function indexed(records: Snapshot) {
  // Validate one coherent snapshot, including voided transfers and duplicated receipts.
  const settlement = settlementPreview(records);
  const purchases = new Map<string, { revision: string; value: z.infer<typeof purchase> }>();
  const payments = new Map<string, { revision: string; value: Repayment }>();
  const reversed = new Map<string, string>();
  for (const record of records) {
    if (record.deleted) continue;
    const revision = record.updatedAt;
    if (record.type === 'tupa.purchase')
      purchases.set(record.id, { revision, value: purchase.parse(record.payload.purchase) });
    if (record.type === 'tupa.repayment')
      payments.set(record.id, { revision, value: repayment.parse(record.payload.repayment) });
    if (record.type === 'tupa.repaymentReversal')
      reversed.set(reversal.parse(record.payload.reversal).repaymentId, record.id);
  }
  return { settlement, purchases, payments, reversed };
}

function amounts() {
  return {
    paidMinor: 0n,
    owedMinor: 0n,
    sentMinor: 0n,
    receivedMinor: 0n,
    returnedMinor: 0n,
    reductionMinor: 0n,
    spendingMinor: 0n,
    cashDeltaMinor: 0n,
    balanceMinor: 0n,
  };
}
type MemberAmounts = ReturnType<typeof amounts>;

interface Review {
  currency: string;
  originalRevision: string;
  originalMinor: bigint;
  refundedMinor: bigint;
  remainingMinor: bigint;
  members: Map<string, MemberAmounts>;
  refundKeys: string[];
  activeRepayments: string[];
  reversedRepayments: Map<string, string>;
}

/** Local hypothetical returns against a single current zone snapshot. No posting. */
export function reconcilePurchases(records: Snapshot, lines: readonly RefundLine[] = []) {
  const { settlement, purchases, payments, reversed } = indexed(records);
  const result = new Map<string, Review>();
  for (const [id, { revision, value }] of purchases) {
    const members = new Map<string, MemberAmounts>();
    for (const { participant, minor } of contributions(value))
      members.set(participant, { ...amounts(), paidMinor: BigInt(minor) });
    for (const { participant, minor } of value.shares)
      members.set(participant, {
        ...(members.get(participant) ?? amounts()),
        owedMinor: BigInt(minor),
      });
    const originalMinor = BigInt(value.totalMinor);
    result.set(id, {
      currency: value.currency,
      originalRevision: revision,
      originalMinor,
      refundedMinor: 0n,
      remainingMinor: originalMinor,
      members,
      refundKeys: [],
      activeRepayments: [],
      reversedRepayments: new Map(),
    });
  }
  for (const [id, { value }] of payments) {
    const review = result.get(value.purchaseId)!;
    const voided = reversed.get(id);
    if (voided) {
      review.reversedRepayments.set(id, voided);
      continue;
    }
    review.activeRepayments.push(id);
    review.members.get(value.from)!.sentMinor += BigInt(value.minor);
    review.members.get(value.to)!.receivedMinor += BigInt(value.minor);
  }

  const seen = new Map<string, string>();
  for (const line of lines) {
    const { key, zoneId, originalRevision, refund } = refundLine.parse(line);
    const review = result.get(refund.purchaseId);
    if (
      zoneId !== records[0]?.zoneId ||
      !review ||
      review.originalRevision !== originalRevision ||
      review.currency !== refund.currency
    )
      throw Error('refund_target_changed');
    // zod returns a fresh copy, so canonicalizing allocations cannot change caller data.
    for (const side of [refund.returnedTo, refund.reductions])
      side.sort((a, b) =>
        a.participant < b.participant ? -1 : a.participant > b.participant ? 1 : 0,
      );
    const signature = JSON.stringify(refund);
    if (seen.has(key)) {
      if (seen.get(key) !== signature) throw Error('conflicting_refund');
      continue;
    }
    seen.set(key, signature);
    for (const side of ['returnedTo', 'reductions'] as const) {
      const allocation = side === 'returnedTo' ? 'returnedMinor' : 'reductionMinor';
      const limit = side === 'returnedTo' ? 'paidMinor' : 'owedMinor';
      let sum = 0n;
      const participants = new Set<string>();
      for (const { participant, minor } of refund[side]) {
        const member = review.members.get(participant);
        if (
          !member ||
          participants.has(participant) ||
          member[allocation] + BigInt(minor) > member[limit]
        )
          throw Error('invalid_refund_participant');
        participants.add(participant);
        member[allocation] += BigInt(minor);
        sum += BigInt(minor);
      }
      if (sum !== BigInt(refund.minor)) throw Error('refund_mismatch');
    }
    review.refundedMinor += BigInt(refund.minor);
    review.remainingMinor -= BigInt(refund.minor);
    review.refundKeys.push(key);
  }
  const currencies = new Map<string, { spendingMinor: bigint; refundedMinor: bigint }>();
  for (const [id, review] of result) {
    const original = settlement.get(review.currency)!.purchases.get(id)!;
    for (const [person, row] of review.members) {
      row.spendingMinor = row.owedMinor - row.reductionMinor;
      row.cashDeltaMinor = row.receivedMinor + row.returnedMinor - row.paidMinor - row.sentMinor;
      row.balanceMinor = -row.cashDeltaMinor - row.spendingMinor;
      if (
        row.balanceMinor !==
        BigInt(original.get(person)!) + row.reductionMinor - row.returnedMinor
      )
        throw Error('unbalanced_purchase');
    }
    review.activeRepayments.sort();
    review.refundKeys.sort();
    const totals = currencies.get(review.currency) ?? { spendingMinor: 0n, refundedMinor: 0n };
    totals.spendingMinor += review.remainingMinor;
    totals.refundedMinor += review.refundedMinor;
    currencies.set(review.currency, totals);
  }
  return { purchases: result, currencies };
}

const correction = reference.extend({
  repaymentId: z.uuidv7(),
  reversalDay: z.iso.date(),
  replacement: repayment.optional(),
});
export type RepaymentCorrection = z.infer<typeof correction>;

/** Model reversal and optional replacement of one active repayment, without mutating the facts. */
export function previewRepaymentCorrection(records: Snapshot, draft: RepaymentCorrection) {
  const { repaymentId, zoneId, originalRevision, reversalDay, replacement } =
    correction.parse(draft);
  const { settlement, purchases, payments, reversed } = indexed(records);
  const target = payments.get(repaymentId);
  if (!target || target.revision !== originalRevision || records[0]?.zoneId !== zoneId)
    throw Error('repayment_target_changed');
  if (reversed.has(repaymentId)) throw Error('already_reversed');
  const original = target.value;
  const { currency, purchaseId } = original;
  const reverse = reversal.parse({ ...original, repaymentId, day: reversalDay });
  if (!matchesReversal(original, reverse)) throw Error('invalid_reversal');
  if (replacement && (replacement.purchaseId !== purchaseId || replacement.currency !== currency))
    throw Error('invalid_replacement');
  const bill = purchases.get(purchaseId)!;
  const remaining = [...payments]
    .filter(
      ([id, row]) => id !== repaymentId && !reversed.has(id) && row.value.purchaseId === purchaseId,
    )
    .map(([, row]) => row.value);
  const before = settlement.get(currency)!.purchases.get(purchaseId)!;
  const afterReversal = positions(purchaseId, bill.value, remaining);
  const afterCorrection = positions(
    purchaseId,
    bill.value,
    replacement ? [...remaining, replacement] : remaining,
  );
  return {
    purchaseId,
    currency,
    originalRevision,
    purchaseRevision: bill.revision,
    reversal: reverse,
    replacement,
    before,
    afterReversal,
    afterCorrection,
  };
}
