import { validate, type CloudRecord, type Payload } from '@tupa/schemas';
import { uuid7 } from '@tupa/sdk/uuid';
import type { NewRecord, RecordStore, Snapshot, Write } from './types';

/** Keeps records in memory. For samples, previews and tests. Applies the same validation as the server. */
export function memoryStore(start: readonly CloudRecord[] = []): RecordStore {
  const records = new Map(start.map((record) => [record.id, record]));
  const listeners = new Set<() => void>();
  let snapshot: Snapshot = { records: start, zones: {}, pending: 0, sync: 'demo', ready: true };
  let counter = 0;

  const publish = () => {
    snapshot = { ...snapshot, records: [...records.values()].filter((r) => !r.deleted) };
    for (const listener of listeners) listener();
  };
  const clock = () =>
    `${String(Date.now()).padStart(13, '0')}-${String(counter++ % 1_000_000).padStart(6, '0')}-00000000-0000-7000-8000-000000000000`;

  const make = (zoneId: string, type: string, payload: Payload) => {
    const id = uuid7();
    validate(type, payload);
    records.set(id, {
      id,
      zoneId,
      type,
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: clock(),
      updatedBy: 'demo',
      clocks: {},
      deleted: false,
      payload,
    });
    return id;
  };
  const find = (zoneId: string, id: string) => {
    const record = records.get(id);
    if (!record || record.zoneId !== zoneId) throw Error('record_not_found');
    return record;
  };
  const apply = (zoneId: string, write: Write) => {
    if (write.kind === 'create') return make(zoneId, write.type, write.payload);
    const record = find(zoneId, write.id);
    if (write.kind === 'update') {
      const payload = { ...record.payload, ...write.patch };
      for (const key of write.unset ?? []) delete payload[key];
      validate(record.type, payload);
      records.set(record.id, { ...record, payload, updatedAt: clock() });
    } else {
      records.set(record.id, { ...record, deleted: write.kind === 'remove', updatedAt: clock() });
    }
    return undefined;
  };
  /** All writes of one call succeed, or none do. */
  const atomic = <T>(work: () => T) => {
    const before = new Map(records);
    try {
      const result = work();
      publish();
      return result;
    } catch (error) {
      records.clear();
      for (const [id, record] of before) records.set(id, record);
      throw error;
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    async createZone(_label, header, more: readonly NewRecord[] = []) {
      return atomic(() => {
        const zoneId = uuid7();
        const id = make(zoneId, header.type, header.payload);
        for (const { type, payload } of more) make(zoneId, type, payload);
        return { zoneId, id };
      });
    },
    async write(zoneId, writes) {
      return atomic(() =>
        writes.map((write) => apply(zoneId, write)).filter((id): id is string => id !== undefined),
      );
    },
    async sync() {},
    async close() {
      listeners.clear();
    },
  };
}
