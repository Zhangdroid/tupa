import { createAccount, type AccountState } from '@tupa/account';
import { useLanguageChoice, useLocale, useTranslations } from '@tupa/app-web/i18n';
import { memoryStore, RecordsProvider, useSnapshot, type RecordStore } from '@tupa/app-web/records';
import { browserStore } from '@tupa/app-web/records/browser';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { addSamples } from '../core/samples';
import { Empty } from './empty';

const account = createAccount({ label: 'Trip' });
const subscribe = (listener: () => void) => account.subscribe(listener);
const getState = () => account.state;

interface Session {
  account: typeof account;
  state: AccountState;
  demo: boolean;
  setDemo: (demo: boolean) => void;
}
const Context = createContext<Session | null>(null);
export const useSession = () => use(Context)!;

const DEMO_KEY = 'tupa.trip.demo';

/** Chooses where records come from: this person's server, or samples that disappear with the tab. */
export function SessionProvider({ children, welcome }: { children: ReactNode; welcome: ReactNode }) {
  const state = useSyncExternalStore(subscribe, getState);
  const [demo, setDemo] = useState(() => sessionStorage.getItem(DEMO_KEY) === '1');
  const change = useCallback((next: boolean) => {
    if (next) sessionStorage.setItem(DEMO_KEY, '1');
    else sessionStorage.removeItem(DEMO_KEY);
    setDemo(next);
  }, []);
  const value = useMemo(
    () => ({ account, state, demo, setDemo: change }),
    [state, demo, change],
  );

  // Signing in from any Tupa app ends the samples.
  if (demo && state.status === 'signed-in') change(false);

  return (
    <Context value={value}>
      {demo ? (
        <Samples>{children}</Samples>
      ) : state.status === 'signed-in' ? (
        <Records key={state.user.id} user={state.user}>
          {children}
        </Records>
      ) : state.status === 'signed-out' ? (
        welcome
      ) : null}
    </Context>
  );
}

/** Kept outside React so that changing the language keeps edits made to the samples. */
let samples: { store: RecordStore; ready: Promise<void> } | undefined;

function Samples({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const { choice } = useLanguageChoice();
  const [store, setStore] = useState<RecordStore>();
  useEffect(() => {
    if (!samples) {
      const fresh = memoryStore();
      samples = { store: fresh, ready: addSamples(fresh, locale) };
    }
    const { store: current, ready } = samples;
    void ready.then(() => setStore(current));
  }, [locale, choice]);
  return store && <RecordsProvider store={store}>{children}</RecordsProvider>;
}

function Records({ user, children }: { user: { id: string; zoneId: string }; children: ReactNode }) {
  const [store, setStore] = useState<RecordStore>();
  const { id, zoneId } = user;
  useEffect(() => {
    const opened = browserStore({ user: { id, zoneId }, directory: 'trip' });
    setStore(opened);
    return () => void opened.close();
  }, [id, zoneId]);
  return (
    store && (
      <RecordsProvider store={store}>
        <WhenReady>{children}</WhenReady>
      </RecordsProvider>
    )
  );
}

function WhenReady({ children }: { children: ReactNode }) {
  const { ready, failed } = useSnapshot();
  const t = useTranslations('signIn');
  if (failed)
    return (
      <Empty
        title={t('storage')}
        body={t('storageBody')}
        action={t('reload')}
        onAction={() => location.reload()}
      />
    );
  return ready ? children : null;
}
