import { CloudError } from '@tupa/sdk';
import { AsyncButton, Card, HoldButton, TextField, useField } from '@tupa/controls';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Account, type AccountState } from './index';
import { type AccountMessages, accountMessages } from './messages';

interface AccountContext {
  account: Account | null;
  language: string;
}
const Context = createContext<AccountContext | null>(null);
const loading: AccountState = { status: 'loading' };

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
    const current = given ?? new Account({ label: browserName() });
    setAccount(current);
    void current.restore();
    return () => {
      if (!given) current.close();
    };
  }, [given]);
  return <Context value={{ account, language }}>{children}</Context>;
};

const useAccountContext = () => {
  const value = useContext(Context);
  if (!value) throw Error('Put AccountProvider around the app.');
  return value;
};
const never = () => () => {};

/** The state, and the account once the page runs in a browser. */
export const useAccount = (): { state: AccountState; account: Account | null } => {
  const { account } = useAccountContext();
  const state = useSyncExternalStore(
    account?.subscribe ?? never,
    () => account?.state ?? loading,
    () => loading,
  );
  return { state, account };
};

const explain = (error: unknown, text: AccountMessages) => {
  if (error instanceof CloudError) {
    if (error.message === 'invalid_credentials') return text.wrong;
    if (error.message === 'invalid_passkey') return text.wrongPasskey;
    if (error.status === 429) return text.limited;
    return text.failed;
  }
  return error instanceof TypeError ? text.unreachable : text.failed;
};
/** Closing the passkey dialog is a choice, not a problem to report. */
const dismissed = (error: unknown) =>
  error instanceof DOMException && ['NotAllowedError', 'AbortError'].includes(error.name);

export interface WelcomePageProps {
  /** The app's illustration. It fills its panel: beside the form, or above it on a phone. */
  artwork?: ReactNode;
  /** A new value plays the entrance again, for the next step of the same page. */
  step?: string;
  children: ReactNode;
}

/** The layout of the pages before the app opens, such as signing in and the first setup. */
export const WelcomePage = ({ artwork, step, children }: WelcomePageProps) => (
  <div className="ta-page" data-artwork={artwork ? '' : undefined}>
    {artwork && (
      <div className="ta-artwork" aria-hidden="true">
        {artwork}
      </div>
    )}
    <div className="ta-side">
      <div key={step} className="ta-form">
        {children}
      </div>
    </div>
  </div>
);

export interface SignInScreenProps {
  /** The name of the app. */
  app: string;
  /** The app's illustration. */
  artwork?: ReactNode;
}

/** The whole page for someone who is signed out. Put it inside the app's `Stage`. */
export const SignInScreen = ({ app, artwork }: SignInScreenProps) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const email = useField('', (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim()) ? null : text.needEmail,
  );
  const password = useField('', (value) => (value ? null : text.needPassword));
  const [problem, setProblem] = useState<string | null>(null);

  const signIn = async () => {
    setProblem(null);
    // Check both, and leave the focus on the first that needs attention.
    const passwordReady = password.check();
    if (!email.check() || !passwordReady) throw new Unfinished();
    await account?.signIn({ email: email.value.trim(), password: password.value });
  };
  const report = (error: unknown) => {
    if (error instanceof Unfinished || dismissed(error)) return;
    if (error instanceof CloudError && error.message === 'invalid_credentials')
      password.setError(text.wrong);
    else setProblem(explain(error, text));
  };
  return (
    <WelcomePage artwork={artwork}>
      <form noValidate onSubmit={(event) => event.preventDefault()}>
        <header>
          <h1>{text.title(app)}</h1>
          <p>{text.intro}</p>
        </header>
        <TextField
          label={text.email}
          type="email"
          name="email"
          autoComplete="username webauthn"
          autoCapitalize="none"
          spellCheck={false}
          {...email.props}
        />
        <TextField
          label={text.password}
          type="password"
          name="password"
          autoComplete="current-password"
          {...password.props}
        />
        <AsyncButton
          type="submit"
          variant="primary"
          disabled={!account}
          action={signIn}
          onError={report}
          busy={text.busy}
          done={text.done}
        >
          {text.signIn}
        </AsyncButton>
        <AsyncButton
          variant="ghost"
          disabled={!account}
          action={async () => {
            setProblem(null);
            await account?.signInWithPasskey();
          }}
          onError={report}
          busy={text.passkeyBusy}
          done={text.done}
        >
          {text.passkey}
        </AsyncButton>
        <p className="ta-problem" role="alert">
          {problem}
        </p>
        <p className="ta-server">{account ? new URL(account.origin).host : '\u00a0'}</p>
      </form>
    </WelcomePage>
  );
};
class Unfinished extends Error {}

/** The account part of a settings page. */
export const AccountSection = () => {
  const { account, state } = useAccount();
  const text = accountMessages(useAccountContext().language);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!account || state.status !== 'signed-in') return null;
  const { user, offline } = state;
  return (
    <Card as="section" className="ta-account">
      <h2>{text.account}</h2>
      <dl>
        <div>
          <dt>{user.name}</dt>
          <dd>{user.email}</dd>
        </div>
        <div>
          <dt>{text.server}</dt>
          <dd>{new URL(account.origin).host}</dd>
        </div>
      </dl>
      <div className="ta-sign-out">
        <HoldButton
          icon="close"
          onConfirm={() => {
            setFailed(false);
            account.signOut().catch(() => mounted.current && setFailed(true));
          }}
        >
          {text.signOut}
        </HoldButton>
        <p role="status">
          {failed ? text.signOutFailed : offline ? text.offline : text.signOutHint}
        </p>
      </div>
    </Card>
  );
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
