import { AccountProvider, useAccount } from '@tupa/account/react';
import { useLocale } from '@tupa/app-web/i18n';
import { memoryStore, RecordsProvider, type RecordStore } from '@tupa/app-web/records';
import { browserStore } from '@tupa/app-web/records/browser';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { addSamples } from '../core/samples';

interface Session {
  /** `open` once there is a store to read from. */
  phase: 'loading' | 'welcome' | 'open';
  demo: boolean;
  setDemo: (demo: boolean) => void;
}
const Context = createContext<Session | null>(null);
export const useSession = () => use(Context)!;

const DEMO_KEY = 'tupa.trip.demo';
/** Stands in until the real store is open, so the page around it never has to be rebuilt. */
const nothing = memoryStore();
/** Kept outside React so that changing the language keeps edits made to the samples. */
let samples: Promise<RecordStore> | undefined;
const openSamples = async (locale: string) => {
  const store = memoryStore();
  await addSamples(store, locale);
  return store;
};

/** Chooses where records come from: this person's server, or samples that vanish with the tab. */
export function SessionProvider({ children }: { children: ReactNode }) {
  return (
    <AccountProvider language={useLocale()}>
      <Session>{children}</Session>
    </AccountProvider>
  );
}

function Session({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const { state } = useAccount();
  const [demo, setOwnDemo] = useState(() => sessionStorage.getItem(DEMO_KEY) === '1');
  const setDemo = useCallback((next: boolean) => {
    if (next) sessionStorage.setItem(DEMO_KEY, '1');
    else sessionStorage.removeItem(DEMO_KEY);
    setOwnDemo(next);
  }, []);
  const [opened, setOpened] = useState<{ key: string; store: RecordStore }>();

  const user = state.status === 'signed-in' ? state.user : undefined;
  // Signing in from any Tupa app ends the samples.
  useEffect(() => {
    if (user) setDemo(false);
  }, [user, setDemo]);

  const [id, zoneId] = [user?.id, user?.zoneId];
  const key = id ?? (demo ? 'demo' : undefined);
  useEffect(() => {
    if (id && zoneId) {
      const store = browserStore({ user: { id, zoneId }, directory: 'tupa.trip' });
      setOpened({ key: id, store });
      return () => void store.close();
    }
    if (!demo) return;
    let current = true;
    samples ??= openSamples(locale);
    void samples.then((store) => current && setOpened({ key: 'demo', store }));
    return () => {
      current = false;
    };
  }, [id, zoneId, demo, locale]);

  const store = opened && opened.key === key ? opened.store : undefined;
  const phase = store ? 'open' : state.status === 'signed-out' && !demo ? 'welcome' : 'loading';
  const value = useMemo(() => ({ phase, demo, setDemo }) as const, [phase, demo, setDemo]);
  return (
    <Context value={value}>
      <RecordsProvider store={store ?? nothing}>{children}</RecordsProvider>
    </Context>
  );
}
