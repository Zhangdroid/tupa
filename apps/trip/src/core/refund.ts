import type { PurchaseRecord } from './model';

const parts = (text: string) =>
  text.toLowerCase().match(/[\p{Script=Han}]|(?!\p{Script=Han})\p{L}{3,}/gu) ?? [];

/**
 * The expenses that a refund can belong to. The one that the words name comes first, then the newest.
 * `shared/Core/Refund.swift` and `Refund.kt` do the same.
 */
export function refundable(
  purchases: readonly PurchaseRecord[],
  name: string,
  currency: string,
  minor = 0,
): PurchaseRecord[] {
  const said = new Set(parts(name));
  const named = ({ payload }: PurchaseRecord) =>
    parts(payload.purchase.title ?? '').filter((part) => said.has(part)).length;
  return purchases
    .filter(
      ({ locked, payload: { purchase } }) =>
        !locked && purchase.currency === currency && purchase.totalMinor >= minor,
    )
    .sort(
      (a, b) => named(b) - named(a) || b.payload.purchase.day.localeCompare(a.payload.purchase.day),
    )
    .slice(0, 5);
}
