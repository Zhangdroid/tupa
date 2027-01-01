import { createContext, use, useState, useSyncExternalStore, type ReactNode } from 'react';
import { emptySnapshot, type RecordStore } from './types';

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
export function useArrived() {
  const { ready, sync } = useSnapshot();
  const [arrived, setArrived] = useState(false);
  const isHere = ready && sync !== 'syncing';
  if (isHere && !arrived) setArrived(true);
  return arrived || isHere;
}
