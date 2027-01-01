import { useSnapshot } from '@tupa/app-web/records';
import { createContext, use, useMemo, type ReactNode } from 'react';
import { readBooks, type Book } from '../core/model';

const Context = createContext<{ books: Book[]; known: boolean }>({ books: [], known: false });

/** The books, read once for every screen and sheet. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const { records, ready, sync } = useSnapshot();
  const books = useMemo(() => readBooks(records), [records]);
  // On a new device they only arrive with the first sync.
  const known = books.length > 0 || (ready && sync !== 'syncing');
  const value = useMemo(() => ({ books, known }), [books, known]);
  return <Context value={value}>{children}</Context>;
}
export const useLibrary = () => use(Context);
