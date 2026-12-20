import type { CloudRecord } from './index';
import {
  financialRecords,
  isFinancial,
  matchesReversal,
  positions,
  type Purchase,
  type Repayment,
  type Reversal,
} from './finance';

type Fact = Pick<CloudRecord, 'id' | 'type' | 'zoneId' | 'updatedAt' | 'deleted' | 'payload'>;

interface CurrencySummary {
  spendingMinor: bigint;
  members: Map<string, { receivableMinor: bigint; payableMinor: bigint; netMinor: bigint }>;
  purchases: Map<string, Map<string, number>>;
}

/** Requires one complete source-zone snapshot. Never pass a history feed or a personal view. */
export function settlementPreview(records: readonly Fact[]) {
  const seen = new Map<string, string>();
  const purchases = new Map<string, Purchase>();
  const transfers = new Map<string, Repayment>();
  const corrections = new Map<string, Reversal>();
  for (const record of records) {
    if (record.zoneId !== records[0]!.zoneId) throw Error('mixed_zones');
    const { id, type, deleted, payload, updatedAt } = record;
    if (!isFinancial(type)) continue;
    if (deleted && type !== 'tupa.purchase') throw Error('immutable_repayment');
    const data = financialRecords[type].parse(payload);
    const fingerprint = JSON.stringify([updatedAt, deleted, data]);
    if (seen.has(id)) {
      if (seen.get(id) !== fingerprint) throw Error('mixed_revisions');
      continue;
    }
    seen.set(id, fingerprint);
    if (deleted) continue;
    if ('purchase' in data) purchases.set(id, data.purchase);
    else if ('repayment' in data) transfers.set(id, data.repayment);
    else {
      const { repaymentId } = data.reversal;
      if (corrections.has(repaymentId)) throw Error('already_reversed');
      corrections.set(repaymentId, data.reversal);
    }
  }

  for (const [id, correction] of corrections) {
    const transfer = transfers.get(id);
    if (!transfer || !matchesReversal(transfer, correction)) throw Error('invalid_reversal');
  }
  const active = new Map<string, Repayment[]>();
  for (const [id, transfer] of transfers) {
    const purchase = purchases.get(transfer.purchaseId);
    if (purchase?.currency !== transfer.currency) throw Error('invalid_purchase');
    if (corrections.has(id)) {
      // Check the original direction and amount even for a voided transfer.
      positions(transfer.purchaseId, purchase, [transfer]);
      continue;
    }
    const list = active.get(transfer.purchaseId) ?? [];
    list.push(transfer);
    active.set(transfer.purchaseId, list);
  }

  const result = new Map<string, CurrencySummary>();
  for (const [id, purchase] of purchases) {
    const summary: CurrencySummary = result.get(purchase.currency) ?? {
      spendingMinor: 0n,
      members: new Map(),
      purchases: new Map(),
    };
    const remaining = positions(id, purchase, active.get(id));
    summary.purchases.set(id, remaining);
    summary.spendingMinor += BigInt(purchase.totalMinor);
    for (const [member, amount] of remaining) {
      const balance = summary.members.get(member) ?? {
        receivableMinor: 0n,
        payableMinor: 0n,
        netMinor: 0n,
      };
      if (amount > 0) balance.receivableMinor += BigInt(amount);
      else balance.payableMinor -= BigInt(amount);
      balance.netMinor += BigInt(amount);
      summary.members.set(member, balance);
    }
    result.set(purchase.currency, summary);
  }
  return result;
}
