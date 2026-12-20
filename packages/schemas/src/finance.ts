import { z } from 'zod';

const participant = z.uuidv7();
const minor = z.int().nonnegative();
const currency = z.string().regex(/^[A-Z]{3}$/);
const day = z.iso.date();

export const purchase = z
  .strictObject({
    day,
    title: z.string().trim().min(1).max(1024).optional(),
    currency,
    totalMinor: minor.positive(),
    payer: participant,
    shares: z.array(z.strictObject({ participant, minor })).min(1),
  })
  .superRefine(({ shares, totalMinor }, ctx) => {
    if (
      new Set(shares.map((s) => s.participant)).size !== shares.length ||
      shares.reduce((sum, s) => sum + BigInt(s.minor), 0n) !== BigInt(totalMinor)
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid allocation' });
  });
export const repayment = z
  .strictObject({
    day,
    currency,
    purchaseId: z.uuidv7(),
    from: participant,
    to: participant,
    minor: minor.positive(),
  })
  .refine((item) => item.from !== item.to);

export const reversal = repayment.safeExtend({ repaymentId: z.uuidv7() });
export const financialRecords = {
  'tupa.repaymentReversal': z.strictObject({ reversal }),
  'tupa.purchase': z.strictObject({ purchase }),
  'tupa.repayment': z.strictObject({ repayment }),
};
export function isFinancial(type: string) {
  return Object.hasOwn(financialRecords, type);
}
export type Purchase = z.infer<typeof purchase>;
export type Repayment = z.infer<typeof repayment>;

export function equalShares(totalMinor: number, participants: readonly string[]) {
  minor.positive().parse(totalMinor);
  const ids = z.array(participant).min(1).parse(participants).sort();
  if (new Set(ids).size !== ids.length) throw Error('duplicate_participant');
  const each = BigInt(totalMinor) / BigInt(ids.length);
  const extra = BigInt(totalMinor) % BigInt(ids.length);
  return ids.map((participant, i) => ({
    participant,
    minor: Number(each) + (BigInt(i) < extra ? 1 : 0),
  }));
}

export function outstanding(
  purchaseId: string,
  p: Purchase,
  debtor: string,
  payments: readonly Repayment[],
) {
  if (debtor === p.payer) return 0;
  const share = p.shares.find((s) => s.participant === debtor)?.minor ?? 0;
  return payments.reduce(
    (n, r) =>
      r.purchaseId === purchaseId &&
      r.from === debtor &&
      r.to === p.payer &&
      r.currency === p.currency
        ? n - r.minor
        : n,
    share,
  );
}

export const activity = z.strictObject({
  kind: z.enum(['purchase', 'repayment']),
  day,
  currency,
  spendingMinor: minor,
  cashDeltaMinor: z.int(),
  balanceDeltaMinor: z.int(),
});
export type Activity = z.infer<typeof activity>;

export function personalActivity(
  type: string,
  data: unknown,
  viewer: string,
): Activity | undefined {
  if (type === 'tupa.purchase') {
    const p = financialRecords[type].parse(data).purchase;
    const share = p.shares.find((s) => s.participant === viewer);
    const paid = viewer === p.payer ? p.totalMinor : 0;
    if (!paid && !share?.minor) return;
    const spendingMinor = share?.minor ?? 0;
    return {
      kind: 'purchase',
      day: p.day,
      currency: p.currency,
      spendingMinor,
      cashDeltaMinor: paid ? -paid : 0,
      balanceDeltaMinor: paid - spendingMinor,
    };
  }
  if (type === 'tupa.repayment' || type === 'tupa.repaymentReversal') {
    const r =
      type === 'tupa.repayment'
        ? financialRecords[type].parse(data).repayment
        : financialRecords[type].parse(data).reversal;
    if (viewer !== r.to && viewer !== r.from) return;
    // The v1 view exposes the direction of the transfer, never the linked source ID.
    const cashDeltaMinor =
      (viewer === r.to ? r.minor : -r.minor) * (type === 'tupa.repayment' ? 1 : -1);
    return {
      kind: 'repayment',
      day: r.day,
      currency: r.currency,
      spendingMinor: 0,
      cashDeltaMinor,
      balanceDeltaMinor: -cashDeltaMinor,
    };
  }
}

// Add once per stable key. Conflicting revisions require a fresh snapshot,
// since an opaque revision has no ordering. Keep exact totals per currency.
export function balances(entries: readonly (Activity & { key: string; revision: string })[]) {
  const totals = new Map<
    string,
    { spendingMinor: bigint; cashDeltaMinor: bigint; balanceDeltaMinor: bigint }
  >();
  const revisions = new Map<string, string>();
  for (const entry of entries) {
    if (revisions.has(entry.key)) {
      if (revisions.get(entry.key) !== entry.revision) throw Error('mixed_revisions');
      continue;
    }
    revisions.set(entry.key, entry.revision);
    const sum = totals.get(entry.currency) ?? {
      spendingMinor: 0n,
      cashDeltaMinor: 0n,
      balanceDeltaMinor: 0n,
    };
    sum.spendingMinor += BigInt(entry.spendingMinor);
    sum.cashDeltaMinor += BigInt(entry.cashDeltaMinor);
    sum.balanceDeltaMinor += BigInt(entry.balanceDeltaMinor);
    totals.set(entry.currency, sum);
  }
  return totals;
}
