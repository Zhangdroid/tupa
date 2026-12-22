import { validate, type CloudRecord } from '@tupa/schemas';
import { memoryStore } from './memory';
import type { RecordStore } from './types';

interface Saved {
  records: CloudRecord[];
  /** The local day, the language and the release of the examples. */
  made: string;
  /** Whether the visitor changed anything. */
  changed: boolean;
}

/**
 * Records of the public demo. They stay in this browser and are never sent anywhere. Examples are
 * planned around today, so each day and each release starts with new ones until the visitor changes
 * something.
 */
export async function demoStore({
  name,
  made,
  addSamples,
  storage = localStorage,
}: {
  name: string;
  made: string;
  addSamples: (store: RecordStore) => Promise<void>;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}): Promise<RecordStore> {
  const read = (text: string | null): Saved | undefined => {
    try {
      const saved = JSON.parse(text ?? 'null') as Saved | null;
      if (!saved || (!saved.changed && saved.made !== made)) return;
      // An older version of the demo may have kept something that no screen can read now.
      for (const { type, payload } of saved.records) validate(type, payload);
      return saved;
    } catch {
      return;
    }
  };
  const save = (records: readonly CloudRecord[], changed: boolean) => {
    try {
      storage.setItem(name, JSON.stringify({ records, made, changed }));
    } catch {
      // Storage is full or refused. The demo then lasts until the page closes.
    }
  };
  const kept = () => {
    try {
      return read(storage.getItem(name));
    } catch {
      return;
    }
  };

  let records = kept()?.records;
  if (!records) {
    const examples = memoryStore();
    await addSamples(examples);
    records = [...examples.getSnapshot().records];
    save(records, false);
  }

  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const open = (records: readonly CloudRecord[]) => {
    const store = memoryStore(records);
    store.subscribe(() => {
      save(store.getSnapshot().records, true);
      tell();
    });
    return store;
  };
  let store = open(records);
  /** Another tab of the demo changed something. */
  const follow = (event: StorageEvent) => {
    const saved = event.key === name && read(event.newValue);
    if (!saved) return;
    store = open(saved.records);
    tell();
  };
  globalThis.addEventListener?.('storage', follow);

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => store.getSnapshot(),
    createZone: (...args) => store.createZone(...args),
    write: (...args) => store.write(...args),
    async sync() {},
    async close() {
      globalThis.removeEventListener?.('storage', follow);
      listeners.clear();
    },
  };
}
