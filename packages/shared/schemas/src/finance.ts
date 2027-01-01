import { numberFormat } from './formats';
import { z } from 'zod';

const participant = z.uuidv7();
const minor = z.int().nonnegative();
const currency = z.string().regex(/^[A-Z]{3}$/);
const day = z.iso.date();

const allocation = z.strictObject({ participant, minor });
function sumsTo(rows: readonly z.infer<typeof allocation>[], total: number) {
  return (
    new Set(rows.map((row) => row.participant)).size === rows.length &&
    rows.reduce((sum, row) => sum + BigInt(row.minor), 0n) === BigInt(total)
  );
}

export const purchase = z
  .strictObject({
    day,
    title: z.string().trim().min(1).max(1024).optional(),
    currency,
    totalMinor: minor.positive(),
    payer: participant.optional(),
    payers: z
      .array(allocation.extend({ minor: minor.positive() }))
      .min(1)
      .optional(),
    shares: z.array(allocation).min(1),
  })
  .superRefine(({ shares, payer, payers, totalMinor }, ctx) => {
    if (
      !sumsTo(shares, totalMinor) ||
      Boolean(payer) === Boolean(payers) ||
      (payers && !sumsTo(payers, totalMinor))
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
export function isFinancial(type: string): type is keyof typeof financialRecords {
  return Object.hasOwn(financialRecords, type);
}
export type Purchase = z.infer<typeof purchase>;
export type Repayment = z.infer<typeof repayment>;
export type Reversal = z.infer<typeof reversal>;

export function matchesReversal(original: Repayment, r: Reversal) {
  return (
    r.day >= original.day &&
    r.currency === original.currency &&
    r.minor === original.minor &&
    r.from === original.from &&
    r.to === original.to &&
    r.purchaseId === original.purchaseId
  );
}

export function shareParticipants(totalMinor: number, participants: readonly string[]) {
  minor.positive().parse(totalMinor);
  const ids = z.array(participant).min(1).parse(participants).sort();
  if (new Set(ids).size !== ids.length) throw Error('duplicate_participant');
  return ids;
}

export function equalShares(totalMinor: number, participants: readonly string[]) {
  const ids = shareParticipants(totalMinor, participants);
  const each = BigInt(totalMinor) / BigInt(ids.length);
  const extra = BigInt(totalMinor) % BigInt(ids.length);
  return ids.map((participant, i) => ({
    participant,
    minor: Number(each) + (BigInt(i) < extra ? 1 : 0),
  }));
}

// Independent arithmetic for protocol callers and weights beyond the client ABI.
function exactPortion(total: bigint, weight: bigint, sum: bigint) {
  const value = total * weight;
  return { base: value / sum, remainder: value % sum };
}

// Largest remainder apportionment. Compare integer remainders so neither
// the size of the bill nor input order changes who gets an extra minor unit.
export function weightedShares(
  totalMinor: number,
  rows: readonly { participant: string; weight: number }[],
  portion?: (
    total: bigint,
    weight: bigint,
    sum: bigint,
  ) => { base: bigint; remainder: bigint } | undefined,
) {
  const total = BigInt(minor.positive().parse(totalMinor));
  const inputs = z
    .array(z.strictObject({ participant, weight: minor }))
    .min(1)
    .parse(rows);
  if (new Set(inputs.map((row) => row.participant)).size !== inputs.length)
    throw Error('duplicate_participant');
  const sum = inputs.reduce((n, row) => n + BigInt(row.weight), 0n);
  if (!sum) throw Error('empty_allocation');
  let left = total;
  const shares = inputs.map(({ participant, weight }) => {
    const units = BigInt(weight);
    const { base, remainder } = portion?.(total, units, sum) ?? exactPortion(total, units, sum);
    left -= base;
    return { participant, minor: Number(base), remainder };
  });
  const byId = (a: { participant: string }, b: { participant: string }) =>
    a.participant < b.participant ? -1 : a.participant > b.participant ? 1 : 0;
  shares.sort((a, b) =>
    a.remainder === b.remainder ? byId(a, b) : a.remainder > b.remainder ? -1 : 1,
  );
  for (let i = 0; i < Number(left); i++) shares[i]!.minor++;
  return shares.sort(byId).map(({ participant, minor }) => ({ participant, minor }));
}

export function contributions(p: Purchase) {
  return p.payers ?? [{ participant: p.payer!, minor: p.totalMinor }];
}

// Positive means owed to this participant. Pass only active repayments.
export function positions(purchaseId: string, p: Purchase, payments: readonly Repayment[] = []) {
  const net = new Map<string, number>();
  for (const { participant, minor } of contributions(p)) net.set(participant, minor);
  for (const { participant, minor } of p.shares)
    net.set(participant, (net.get(participant) ?? 0) - minor);
  for (const r of payments) {
    if (r.purchaseId !== purchaseId || r.currency !== p.currency) continue;
    const debit = net.get(r.from) ?? 0,
      credit = net.get(r.to) ?? 0;
    if (r.minor > Math.min(-debit, credit)) throw Error('inconsistent_repayments');
    net.set(r.from, debit + r.minor);
    net.set(r.to, credit - r.minor);
  }
  return net;
}

export function outstanding(
  purchaseId: string,
  p: Purchase,
  debtor: string,
  payments: readonly Repayment[],
) {
  return Math.max(0, -(positions(purchaseId, p, payments).get(debtor) ?? 0));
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
    const paid = contributions(p).find((row) => row.participant === viewer)?.minor ?? 0;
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

/** How many digits an amount of this currency has after the point. */
export const fractionDigits = (currency: string) =>
  numberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** Minor units as a plain number, such as `1280.50`. */
export function amountText(minor: number, currency: string) {
  const digits = fractionDigits(currency);
  const text = String(minor).padStart(digits + 1, '0');
  return digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text;
}
