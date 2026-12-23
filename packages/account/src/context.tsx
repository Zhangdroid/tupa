import { CloudError } from '@tupa/sdk';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { isDemo } from './demo';
import { openDemo } from './demo/connect';
import { DemoNote } from './demo/note';
import { Account, type AccountState } from './index';
import type { AccountMessages } from './messages';
import { keepPages } from './offline';
import { preferences } from './preferences';
import { sendProblemsTo } from './problems';

interface AccountContext {
  account: Account | null;
  language: string;
}
const Context = createContext<AccountContext | null>(null);
const loading: AccountState = { status: 'loading' };
const never = () => () => {};

export interface AccountProviderProps {
  children: ReactNode;
  /** The language of the sign-in screen and account section, such as `zh-Hans`. */
  language: string;
  /** Replaces the sign-in with the server that serves the page. For tests. */
  account?: Account;
}

/** Put one around the app. It finds the sign-in left by any Tupa app on the same server. */
export const AccountProvider = ({ children, language, account: given }: AccountProviderProps) => {
  // A page rendered ahead of time has no browser yet and shows the loading state.
  const [account, setAccount] = useState<Account | null>(given ?? null);
  useEffect(() => {
    let current: Account | undefined;
    let isOver = false;
    const open = () => {
      if (isOver) return;
      current = given ?? new Account({ label: browserName() });
      setAccount(current);
      void current.restore();
    };
    // The server of the demo starts in this browser before anyone asks it.
    if (isDemo && !given) openDemo(browserName()).then(open, () => {});
    else open();
    return () => {
      isOver = true;
      if (!given) current?.close();
    };
  }, [given]);
  useEffect(keepPages, []);
  usePreferenceSync(account);
  useProblemReports(account);
  return (
    <Context value={{ account, language }}>
      {children}
      {isDemo && <DemoNote language={language} />}
    </Context>
  );
};

/** What broke in this browser goes to the server once it can be reached with a sign-in. */
const useProblemReports = (account: Account | null) => {
  useEffect(() => {
    if (!account) return;
    const follow = () => {
      const { state } = account;
      const ready = state.status === 'signed-in' && !state.offline;
      sendProblemsTo(ready ? account.client : undefined);
    };
    follow();
    const stop = account.subscribe(follow);
    return () => {
      stop();
      sendProblemsTo(undefined);
    };
  }, [account]);
};

/** Coming back to a tab looks for changes from other devices, at most this often. */
const syncPause = 60_000;

/** Keeps the choices of the signed-in person the same on all devices. */
const usePreferenceSync = (account: Account | null) => {
  useEffect(() => {
    if (!account) return;
    let last = 0;
    let person: string | undefined;
    const user = () => (account.state.status === 'signed-in' ? account.state.user.id : undefined);
    const sync = () => {
      const id = user();
      if (!id) return;
      last = Date.now();
      // Without a connection the choice waits here for the next occasion.
      preferences.sync(account.client, id, () => user() === id).catch(() => {});
    };
    const signedIn = () => {
      const { state } = account;
      if (state.status === 'signed-in' && !state.offline && state.user.id !== person) sync();
      person = state.status === 'signed-in' && !state.offline ? state.user.id : undefined;
    };
    const visible = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > syncPause) sync();
    };
    signedIn();
    const stop = [
      account.subscribe(signedIn),
      preferences.subscribe(() => preferences.waiting && sync()),
    ];
    addEventListener('online', sync);
    document.addEventListener('visibilitychange', visible);
    return () => {
      for (const end of stop) end();
      removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [account]);
};

export const useAccountContext = () => {
  const value = useContext(Context);
  if (!value) throw Error('Put AccountProvider around the app.');
  return value;
};

/** The state, the language, and the account once the page runs in a browser. */
export const useAccount = (): {
  state: AccountState;
  account: Account | null;
  language: string;
} => {
  const { account, language } = useAccountContext();
  const state = useSyncExternalStore(
    account?.subscribe ?? never,
    () => account?.state ?? loading,
    () => loading,
  );
  return { state, account, language };
};

export const explain = (error: unknown, text: AccountMessages) => {
  if (error instanceof CloudError) {
    if (error.message === 'invalid_credentials') return text.wrong;
    if (error.message === 'invalid_passkey') return text.wrongPasskey;
    if (error.status === 429) return text.limited;
    return text.failed;
  }
  return error instanceof TypeError ? text.unreachable : text.failed;
};
/** Closing the passkey dialog is a choice, not a problem to report. */
export const dismissed = (error: unknown) =>
  error instanceof DOMException && ['NotAllowedError', 'AbortError'].includes(error.name);

export class Unfinished extends Error {}

type SignedIn = Extract<AccountState, { status: 'signed-in' }>;
/** After signing out, the sections stay as they were while their page fades out. */
export const useLastSignedIn = (state: AccountState) => {
  const [last, setLast] = useState<SignedIn | null>(null);
  if (state.status === 'signed-in' && state !== last) setLast(state);
  return state.status === 'signed-in' ? state : last;
};

/** What the owner sees in the list of devices, such as "Safari, iPhone". */
const browserName = () => {
  const agent = navigator.userAgent;
  const find = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(agent))?.[1];
  const browser = find([
    [/Edg\//, 'Edge'],
    [/Firefox\/|FxiOS\//, 'Firefox'],
    [/Chrome\/|CriOS\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ]);
  const device = find([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Macintosh/, 'Mac'],
    [/Windows/, 'Windows'],
    [/Linux/, 'Linux'],
  ]);
  return [browser ?? 'Browser', device].filter(Boolean).join(', ');
};
