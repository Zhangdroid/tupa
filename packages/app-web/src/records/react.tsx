import { createContext, use, useState, useSyncExternalStore, type ReactNode } from 'react';
import { emptySnapshot, type RecordStore, type Snapshot } from './types';

const Context = createContext<RecordStore | null>(null);

export function RecordsProvider({ store, children }: { store: RecordStore; children: ReactNode }) {
  return <Context value={store}>{children}</Context>;
}

export function useRecords() {
  const store = use(Context);
  if (!store) throw Error('RecordsProvider is missing');
  return store;
}

export function useSnapshot() {
  const store = useRecords();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => emptySnapshot);
}

/**
 * Whether the records have come, from this device or else from the server. Only then a page may say
 * that something is not there. It stays true while later changes are fetched.
 */
export function useArrived(hasContent = false) {
  return useFirstRead(useSnapshot(), hasContent);
}

/** Libraries that already subscribe can reuse their snapshot and show cached items immediately. */
export function useFirstRead(
  { ready, sync }: Pick<Snapshot, 'ready' | 'sync'>,
  hasContent: boolean,
) {
  const isHere = hasContent || (ready && sync !== 'syncing');
  // A library may stay mounted when someone signs out or switches to the sample account.
  const store = useRecords();
  const [seen, setSeen] = useState(isHere ? store : null);
  const current = isHere || seen === store ? store : null;
  if (seen !== current) setSeen(current);
  return current !== null;
}
