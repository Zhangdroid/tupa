import { createContext, use, useSyncExternalStore, type ReactNode } from 'react';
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
