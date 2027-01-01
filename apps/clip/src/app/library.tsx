import { useSnapshot } from '@tupa/app-web/records';
import { createContext, use, useMemo, type ReactNode } from 'react';
import { readPages, type Page } from '../core/model';

const Context = createContext<{ pages: Page[]; known: boolean }>({ pages: [], known: false });

/** The pages, read once for every screen and sheet. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const { records, ready, sync } = useSnapshot();
  const pages = useMemo(() => readPages(records), [records]);
  // On a new device they only arrive with the first sync.
  const known = pages.length > 0 || (ready && sync !== 'syncing');
  const value = useMemo(() => ({ pages, known }), [pages, known]);
  return <Context value={value}>{children}</Context>;
}
export const useLibrary = () => use(Context);
