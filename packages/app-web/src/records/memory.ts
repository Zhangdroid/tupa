import { validate, type CloudRecord, type Payload } from '@tupa/schemas';
import { assetHash } from '@tupa/sdk/assets';
import { uuid7 } from '@tupa/sdk/uuid';
import {
  checkWrites,
  type NewRecord,
  type PersonalRecords,
  type RecordStore,
  seenBy,
  type Snapshot,
  type Write,
} from './types';

/** Where the files of a store are kept, by their SHA-256. */
export interface FileShelf {
  get(hash: string): Promise<Blob | undefined>;
  put(hash: string, file: Blob): Promise<void>;
}
const memoryFiles = (): FileShelf => {
  const files = new Map<string, Blob>();
  return {
    get: async (hash) => files.get(hash),
    put: async (hash, file) => void files.set(hash, file),
  };
};

/** Keeps records in memory. For samples, previews and tests. Applies the same validation as the server. */
export function memoryStore(
  start: readonly CloudRecord[] = [],
  files: FileShelf = memoryFiles(),
  /** What the app may see and change, as on a server. Without it, everything. */
  personal?: PersonalRecords,
): RecordStore {
  const home = uuid7();
  const isSeen = personal ? seenBy(personal, home) : () => true;
  const small = new Map<string, Blob>();
  const records = new Map(start.map((record) => [record.id, record]));
  const listeners = new Set<() => void>();
  let snapshot: Snapshot = {
    records: start.filter((r) => !r.deleted && isSeen(r)),
    zones: {},
    home,
    pending: 0,
    sync: 'demo',
    ready: true,
  };
  let counter = 0;

  const publish = () => {
    snapshot = {
      ...snapshot,
      records: [...records.values()].filter((r) => !r.deleted && isSeen(r)),
    };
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

  /** Puts the files away first. The records then only name them. */
  const shelve = <T extends { file?: Blob }>(items: readonly T[]) =>
    Promise.all(
      items.map(async (item) => {
        if (!item.file) return item;
        const assetId = await assetHash(await item.file.arrayBuffer());
        await files.put(assetId, item.file);
        if ('payload' in item)
          return { ...item, payload: { ...(item.payload as Payload), assetId } };
        if ('patch' in item) return { ...item, patch: { ...(item.patch as Payload), assetId } };
        return item;
      }),
    );

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    async createZone(_label, first, others: readonly NewRecord[] = []) {
      const [header, ...more] = (await shelve([first, ...others])) as [NewRecord, ...NewRecord[]];
      return atomic(() => {
        const zoneId = uuid7();
        const id = make(zoneId, header.type, header.payload);
        for (const { type, payload } of more) make(zoneId, type, payload);
        return { zoneId, id };
      });
    },
    async write(zoneId, asked) {
      if (personal) checkWrites(personal, asked, (id) => records.get(id)?.type, zoneId === home);
      const writes = await shelve(asked as readonly (Write & { file?: Blob })[]);
      return atomic(() =>
        writes.map((write) => apply(zoneId, write)).filter((id): id is string => id !== undefined),
      );
    },
    file: (_zoneId, assetId) => files.get(assetId),
    thumbnail: async (_zoneId, assetId) => small.get(assetId),
    async keepThumbnail(_zoneId, assetId, file) {
      small.set(assetId, file);
    },
    async sync() {},
    async close() {
      listeners.clear();
    },
  };
}
