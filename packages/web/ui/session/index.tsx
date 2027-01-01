import type { AppDeclarationInput } from '@tupa/schemas/apps';
import { AccountProvider, useAccount } from '@tupa/account/react';
import { AssistantProvider } from '@tupa/assistant';
import { type Language, useLocale } from '../../core/i18n';
import {
  memoryStore,
  RecordsProvider,
  type PersonalRecords,
  type RecordStore,
} from '../../core/records';
import { browserStore } from '../../core/records/browser';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface Session {
  app: AppInfo;
  /** `open` once there is a store to read from. */
  phase: 'loading' | 'welcome' | 'open';
  /** Records are examples in this browser, not on a server. */
  demo: boolean;
  setDemo: (demo: boolean) => void;
}
const Context = createContext<Session | null>(null);
export const useSession = () => use(Context)!;

/** What is particular to one app. Keep the object outside components. */
export interface AppInfo {
  /** The name that people see. */
  name: string;
  /** The name in other languages, where it has one. */
  names?: Partial<Record<Language, string>>;
  /** The path on the server, such as `trip`. */
  path: string;
  /** The record type of a zone header, such as `tupa.trip`. It finds the zones of this app. */
  directory: string;
  /**
   * What the app's own record types mean, by name, such as which field is the title. The server uses
   * it to find records and to answer questions about them. It gives nobody access.
   */
  types?: AppDeclarationInput['types'];
  /** For an app of single things, such as photos, that lie among everything else of the person. */
  personal?: PersonalRecords;
  /** Examples of the other app that `personal.beside` names, for the samples of someone new. */
  addBeside?: (store: RecordStore, locale: string) => Promise<void>;
  /** The addresses of files that the examples need, below the path of this app. */
  sampleFiles?: readonly string[];
  /** Adds examples in this language. */
  addSamples: (store: RecordStore, locale: string, now?: Date) => Promise<void>;
  /** Whether examples are among the records, and how to take only those out. */
  hasSamples: (store: RecordStore) => boolean;
  removeSamples: (store: RecordStore) => Promise<void>;
}
/** The name of this app in the language of the reader. */
export function useAppName() {
  const { app } = useSession();
  const locale = useLocale();
  return app.names?.[locale as Language] ?? app.name;
}

/** Stands in until the real store is open, so the page around it never has to be rebuilt. */
const nothing = memoryStore();
/** Kept outside React so that changing the language keeps edits made to the samples. */
let samples: Promise<RecordStore> | undefined;
const openSamples = async ({ addSamples, addBeside, personal }: AppInfo, locale: string) => {
  // The app itself may not write there, so its examples come from a store of their own.
  const beside = memoryStore();
  await addBeside?.(beside, locale);
  const store = memoryStore(beside.getSnapshot().records, undefined, personal);
  await addSamples(store, locale);
  return store;
};

/** Chooses where records come from: this person's server, or samples that vanish with the tab. */
export function SessionProvider({ app, children }: { app: AppInfo; children: ReactNode }) {
  return (
    <AccountProvider language={useLocale()}>
      <Session app={app}>{children}</Session>
    </AccountProvider>
  );
}

function Session({ app, children }: { app: AppInfo; children: ReactNode }) {
  const demoKey = `${app.directory}.demo`;
  const locale = useLocale();
  const { state, account } = useAccount();
  const [demo, setOwnDemo] = useState(() => sessionStorage.getItem(demoKey) === '1');
  const setDemo = useCallback((next: boolean) => {
    if (next) sessionStorage.setItem(demoKey, '1');
    else sessionStorage.removeItem(demoKey);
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
      const store = browserStore({
        user: { id, zoneId },
        directory: app.directory,
        types: app.types,
        personal: app.personal,
      });
      setOpened({ key: id, store });
      return () => void store.close();
    }
    if (!demo) return;
    let current = true;
    samples ??= openSamples(app, locale);
    void samples.then((store) => current && setOpened({ key: 'demo', store }));
    return () => {
      current = false;
    };
  }, [id, zoneId, demo, locale, app]);

  const online = state.status === 'signed-in' && !state.offline;
  useEffect(() => {
    if (!app.types || !id || !online || !account) return;
    // Once for each person and version, so that taking it out on the server lasts.
    const manifest = { version: 2, appId: `app.${app.path}`, types: app.types } as const;
    const [name, mark] = [`${app.directory}.types`, `${id} ${JSON.stringify(manifest)}`];
    if (localStorage.getItem(name) === mark) return;
    account.client.installApp(manifest).then(
      () => localStorage.setItem(name, mark),
      // The records work without it. The next visit tries again.
      () => {},
    );
  }, [account, app, id, online]);

  const store = opened && opened.key === key ? opened.store : undefined;
  const phase = store ? 'open' : state.status === 'signed-out' && !demo ? 'welcome' : 'loading';
  const value = useMemo(
    () => ({ app, phase, demo, setDemo }) as const,
    [app, phase, demo, setDemo],
  );
  return (
    <Context value={value}>
      <RecordsProvider store={store ?? nothing}>
        <AssistantProvider app={app.path} onSaved={() => void store?.sync()}>
          {children}
        </AssistantProvider>
      </RecordsProvider>
    </Context>
  );
}
