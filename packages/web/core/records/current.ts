import type { CloudRecord } from '@tupa/schemas';
import { financialRecords, type Purchase } from '@tupa/schemas/finance';

/**
 * Read from one already authorized zone. Collapse replays before dropping
 * tombstones or decoding purchases, so neither can bring an older bill back.
 * Never change the stored rows or discard payment evidence during decoding.
 */
export function currentZone(records: readonly CloudRecord[], zoneId: string) {
  const current = new Map<string, CloudRecord>();
  for (const row of records) {
    if (row.zoneId !== zoneId) continue;
    const previous = current.get(row.id);
    if (!previous || row.updatedAt >= previous.updatedAt) current.set(row.id, row);
  }
  return [...current.values()].filter((row) => !row.deleted);
}

/** Narrow current rows with the same wire schema the server uses on write. */
export function isPurchase(
  row: CloudRecord,
): row is CloudRecord & { payload: { purchase: Purchase } } {
  return row.type === 'tupa.purchase' && financialRecords[row.type].safeParse(row.payload).success;
}
