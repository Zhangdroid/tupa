import { useAccount } from '@tupa/account/react';
import { useSnapshot } from '@tupa/app-web/records';
import { useSession } from '@tupa/app-web/session';
import { today } from '@tupa/app-web/time';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { comingDays, readLibrary, type Coming, type Library } from '../core/model';

interface Kept {
  library: Library;
  /** Every day that is to come within a year, the next one first. */
  days: Coming[];
  /** The day it is, such as 2026-12-24. */
  day: string;
  /** Changes every minute, for the time where someone lives. */
  now: Date;
  /** Names in trips that this device no longer asks about. */
  quiet: ReadonlySet<string>;
  setQuiet: (name: string, quiet: boolean) => void;
  /** Where other apps show the trip or the note, unless these are only samples in this tab. */
  linked: boolean;
}
const Context = createContext<Kept>(null!);
export const useLibrary = () => use(Context);

const quietKey = 'people.quiet';
function readQuiet(): string[] {
  try {
    return JSON.parse(localStorage.getItem(quietKey) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Reads the records once for all screens and sheets, and again when the day changes. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const { records, zones } = useSnapshot();
  const { demo } = useSession();
  const { state } = useAccount();
  const user = state.status === 'signed-in' ? state.user : undefined;
  const [id, name] = [user?.id, user?.name];
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const look = () => setNow(new Date());
    const timer = setInterval(look, 30_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  const [names, setNames] = useState(readQuiet);
  const setQuiet = useCallback(
    (name: string, isQuiet: boolean) =>
      setNames((all) => {
        const next = all.filter((one) => one !== name);
        if (isQuiet) next.push(name);
        localStorage.setItem(quietKey, JSON.stringify(next));
        return next;
      }),
    [],
  );
  const day = today(undefined, now);
  const library = useMemo(
    () => readLibrary(records, zones, { id, name }),
    [records, zones, id, name],
  );
  const days = useMemo(() => comingDays(library, day), [library, day]);
  const value = useMemo(
    () => ({ library, days, day, now, setQuiet, quiet: new Set(names), linked: !demo }),
    [library, days, day, now, names, setQuiet, demo],
  );
  return <Context value={value}>{children}</Context>;
}
