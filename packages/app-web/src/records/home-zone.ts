import type { RecordStore } from './types';

/** Zones being made, so that two quick edits share one. */
const making = new WeakMap<RecordStore, Promise<string>>();

/**
 * The zone for an app with one list for each person, such as books or habits. The first edit makes
 * it. Two devices that start without a connection each make one, so read the records of all zones
 * and write new ones here. Every device then picks the same zone. It is never one that belongs to
 * someone else.
 */
export async function homeZone(store: RecordStore, directory: string): Promise<string> {
  const { records, zones } = store.getSnapshot();
  const oldest = records
    .filter((record) => record.type === directory && !Object.hasOwn(zones, record.zoneId))
    // Ids begin with the time.
    .reduce<string | undefined>(
      (first, { zoneId }) => (first === undefined || zoneId < first ? zoneId : first),
      undefined,
    );
  if (oldest) return oldest;
  let zone = making.get(store);
  if (!zone) {
    zone = store
      .createZone(directory, { type: directory, payload: {} })
      .then(({ zoneId }) => zoneId)
      .finally(() => making.delete(store));
    making.set(store, zone);
  }
  return zone;
}
