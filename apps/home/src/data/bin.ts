import type { CloudRecord } from '@tupa/schemas';
import type { EraseInput, InventoryPage } from '@tupa/schemas/inventory';
import type { TupaClient } from '@tupa/sdk';

type Fetch = (after?: NonNullable<InventoryPage['next']>) => Promise<InventoryPage>;

async function all(fetch: Fetch) {
  const records: CloudRecord[] = [];
  let page = await fetch();
  for (;;) {
    records.push(...page.items.map(({ record }) => record));
    if (!page.next) return records;
    page = await fetch(page.next);
  }
}

/** Payments go before the people in them. What stands for the whole goes last, so an interruption
 * leaves something to delete again. */
export function inOrder(records: readonly CloudRecord[], header: string) {
  const rank = ({ id, type }: CloudRecord) =>
    id === header ? 3 : type === 'tupa.participant' ? 2 : type === 'tupa.purchase' ? 0 : 1;
  return records.toSorted((a, b) => rank(a) - rank(b));
}

/**
 * Moves a thing to the bin. With `isWhole` it stands for its zone, and everything inside goes along.
 * Payments that are settled can't be deleted. They stay behind unseen until the zone is erased.
 */
export async function moveToBin(client: TupaClient, record: CloudRecord, isWhole: boolean) {
  const { zoneId, id } = record;
  const records = isWhole
    ? await all((after) =>
        client.inventoryRecords({
          view: 'entries',
          within: [{ zoneId }],
          limit: 100,
          ...(after ? { after } : {}),
        }),
      )
    : [record];
  const kept = await client.setDeleted(
    zoneId,
    inOrder(
      records.filter(({ type }) => type !== 'tupa.relation'),
      id,
    ),
    true,
  );
  if (kept.some((one) => one.id === id)) throw Error('not_deleted');
}

export async function takeOut(client: TupaClient, { zoneId, id }: EraseInput) {
  const found = (after?: NonNullable<InventoryPage['next']>) =>
    client.bin({ limit: 100, ...(after ? { after } : {}) });
  // The server knows what went along with a trip. A single thing is looked up for its last change.
  const along = await all((after) =>
    client.bin({ zoneId, limit: 100, ...(after ? { after } : {}) }),
  );
  const records = along.length ? along : (await all(found)).filter((one) => one.id === id);
  const kept = await client.setDeleted(zoneId, inOrder(records, id).toReversed(), false);
  if (!records.length || kept.some((one) => one.id === id)) throw Error('not_restored');
}

export async function emptyBin(client: TupaClient) {
  const things = await all((after) => client.bin({ limit: 100, ...(after ? { after } : {}) }));
  for (const { zoneId, id } of things) await client.erase({ zoneId, id });
}
