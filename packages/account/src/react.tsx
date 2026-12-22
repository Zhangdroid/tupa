import { CloudError } from '@tupa/sdk';
import {
  AsyncButton,
  Button,
  Card,
  Ground,
  Grow,
  HoldButton,
  Sheet,
  TextField,
  useField,
} from '@tupa/controls';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { demoUser, isDemo } from './demo';
import { Account, type AccountState } from './index';
import { type AccountMessages, accountMessages } from './messages';

export {
  Brand,
  PageFooter,
  type PageFooterProps,
  pageScript,
  useSavedScheme,
  useSchemeChoice,
} from './frame';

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

/** Without a server every lookup ends as it does without a connection. */
const demoAccount = () =>
  new Account({
    demo: demoUser,
    storage: undefined,
    channel: undefined,
    transport: () => Promise.reject(new TypeError('The demo has no server.')),
  });

/** Put one around the app. It finds the sign-in left by any Tupa app on the same server. */
export const AccountProvider = ({ children, language, account: given }: AccountProviderProps) => {
  // A page rendered ahead of time has no browser yet and shows the loading state.
  const [account, setAccount] = useState<Account | null>(given ?? null);
  useEffect(() => {
    const current = given ?? (isDemo ? demoAccount() : new Account({ label: browserName() }));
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
  /** The brand, above the page. */
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** The layout of the pages before the app opens, such as signing in and the first setup. */
export const WelcomePage = ({ artwork, step, header, footer, children }: WelcomePageProps) => (
  <div className="ta-page" data-artwork={artwork ? '' : undefined}>
    {header}
    <div className="ta-middle">
      {artwork && (
        <div className="ta-artwork" aria-hidden="true">
          {artwork}
          <Ground light="50%" />
        </div>
      )}
      <div className="ta-side" data-page>
        <Card className="ta-form">
          <Grow>
            <div key={step} className="ta-step">
              {children}
            </div>
          </Grow>
        </Card>
      </div>
    </div>
    {footer}
  </div>
);

export interface SignInScreenProps {
  /** The name of the app. */
  app: string;
  /** The app's illustration. */
  artwork?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
}

/** The whole page for someone who is signed out. Put it inside the app's `Stage`. */
export const SignInScreen = ({ app, artwork, header, footer }: SignInScreenProps) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const email = useField('', (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim()) ? null : text.needEmail,
  );
  const password = useField('', (value) => (value ? null : text.needPassword));
  const [problem, setProblem] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);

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
  if (recovering)
    return (
      <WelcomePage header={header} footer={footer} artwork={artwork} step="recover">
        <Recover initialEmail={email.value} onBack={() => setRecovering(false)} />
      </WelcomePage>
    );
  return (
    <WelcomePage header={header} footer={footer} artwork={artwork} step="sign-in">
      <form noValidate onSubmit={(event) => event.preventDefault()}>
        <header>
          <h1 className="t-title">{text.title(app)}</h1>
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
        <button type="button" className="ta-link" onClick={() => setRecovering(true)}>
          {text.lost}
        </button>
        <p className="ta-problem" role="alert">
          {problem}
        </p>
        <p className="ta-server">{account ? new URL(account.origin).host : '\u00a0'}</p>
      </form>
    </WelcomePage>
  );
};
class Unfinished extends Error {}

const Recover = ({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const email = useField(initialEmail, (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim()) ? null : text.needEmail,
  );
  const code = useField('', (value) =>
    /^[0-9a-f]{20}$/i.test(value.replace(/[\s-]/g, '')) ? null : text.needCode,
  );
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form noValidate onSubmit={(event) => event.preventDefault()}>
      <header>
        <h1 className="t-title">{text.recoverTitle}</h1>
        <p>{text.recoverIntro}</p>
      </header>
      <TextField
        label={text.email}
        type="email"
        name="email"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        {...email.props}
      />
      <TextField
        label={text.code}
        name="code"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        {...code.props}
      />
      <AsyncButton
        type="submit"
        variant="primary"
        action={async () => {
          setProblem(null);
          const codeReady = code.check();
          if (!email.check() || !codeReady) throw new Unfinished();
          await account?.recover({ email: email.value.trim(), code: code.value });
        }}
        onError={(error) => {
          if (error instanceof Unfinished) return;
          if (error instanceof CloudError && error.message === 'invalid_code')
            code.setError(text.wrongCode);
          else setProblem(explain(error, text));
        }}
        busy={text.busy}
        done={text.done}
      >
        {text.signIn}
      </AsyncButton>
      <Button variant="ghost" onClick={onBack}>
        {text.back}
      </Button>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </form>
  );
};

/** Shows new recovery codes. The person cannot see them again. */
export const RecoveryCodes = ({ codes, onSaved }: { codes: string[]; onSaved: () => void }) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [copied, setCopied] = useState(false);
  const download = () => {
    const host = new URL(account!.origin).host;
    const url = URL.createObjectURL(
      new Blob([`Tupa, ${host}\n${text.codesHint}\n\n${codes.join('\n')}\n`], {
        type: 'text/plain',
      }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `tupa-recovery-codes-${host.replace(/[^a-z0-9.-]/gi, '-')}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="ta-codes">
      <ul>
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div>
        <Button
          onClick={() => {
            navigator.clipboard.writeText(codes.join('\n')).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
        >
          {copied ? text.copied : text.copy}
        </Button>
        <Button onClick={download}>{text.download}</Button>
      </div>
      <Button variant="primary" onClick={onSaved}>
        {text.saved}
      </Button>
    </div>
  );
};

type Access = Awaited<ReturnType<Account['client']['passkeys']>>;

type SignedIn = Extract<AccountState, { status: 'signed-in' }>;
/** After signing out, the sections stay as they were while their page fades out. */
const useLastSignedIn = (state: AccountState) => {
  const [last, setLast] = useState<SignedIn | null>(null);
  if (state.status === 'signed-in' && state !== last) setLast(state);
  return state.status === 'signed-in' ? state : last;
};

/** Adds passkeys and makes recovery codes. Put it on a settings page. */
export const AccessSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [access, setAccess] = useState<Access | null>(null);
  const [task, setTask] = useState<'passkey' | 'codes'>('passkey');
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState(0);
  const online = state.status === 'signed-in' && !state.offline;
  useEffect(() => {
    if (!account || !online) return;
    let current = true;
    account.client.passkeys().then(
      (value) => current && setAccess(value),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [account, online, changes]);
  if (!account || !shown) return null;
  const start = (next: typeof task) => {
    setTask(next);
    setOpen(true);
  };
  return (
    <Card as="section" className="ta-access">
      <h2 className="t-heading">{text.access}</h2>
      <p>
        {access ? text.accessState(access.keys.length, access.recoveryCodes) : text.accessLoading}
      </p>
      {access?.recoveryCodes === 0 && <p>{text.noWayBack}</p>}
      <div>
        <Button disabled={!access} onClick={() => start('passkey')}>
          {text.addPasskey}
        </Button>
        <Button disabled={!access} onClick={() => start('codes')}>
          {text.newCodes}
        </Button>
      </div>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={task === 'passkey' ? text.addPasskey : text.newCodes}
      >
        {open && access && (
          <AccessTask
            task={task}
            hasPassword={access.hasPassword}
            onChanged={() => setChanges((count) => count + 1)}
            onClose={() => setOpen(false)}
          />
        )}
      </Sheet>
    </Card>
  );
};

const AccessTask = ({
  task,
  hasPassword,
  onChanged,
  onClose,
}: {
  task: 'passkey' | 'codes';
  hasPassword: boolean;
  onChanged: () => void;
  onClose: () => void;
}) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const password = useField('', (value) => (value ? null : text.needPassword));
  const adding = task === 'passkey';
  const run = async () => {
    setProblem(null);
    if (hasPassword && !password.check()) throw new Unfinished();
    const proof = hasPassword ? password.value : undefined;
    if (adding) {
      await account!.addPasskey(proof);
      setTimeout(onClose, 1100);
    } else {
      const made = await account!.createRecoveryCodes(proof);
      setTimeout(() => setCodes(made), 700);
    }
    onChanged();
  };
  if (codes)
    return (
      <div className="ta-task">
        <p>{text.codesHint}</p>
        <RecoveryCodes codes={codes} onSaved={onClose} />
      </div>
    );
  return (
    <form className="ta-task" noValidate onSubmit={(event) => event.preventDefault()}>
      <p>{adding ? text.addPasskeyHint : text.newCodesHint}</p>
      {hasPassword && (
        <TextField
          label={text.confirmPassword}
          type="password"
          name="password"
          autoComplete="current-password"
          {...password.props}
        />
      )}
      <AsyncButton
        type="submit"
        variant="primary"
        action={run}
        onError={(error) => {
          if (error instanceof Unfinished || dismissed(error)) return;
          if (error instanceof CloudError && error.message === 'invalid_credentials')
            password.setError(text.wrongPassword);
          // The browser found one of the passkeys that the server listed.
          else if (error instanceof DOMException && error.name === 'InvalidStateError')
            setProblem(text.hasPasskey);
          else setProblem(explain(error, text));
        }}
        busy={adding ? text.addingPasskey : text.makingCodes}
        done={adding ? text.addedPasskey : text.madeCodes}
      >
        {adding ? text.addPasskey : text.newCodes}
      </AsyncButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </form>
  );
};

const Rename = ({ name, onDone }: { name: string; onDone: () => void }) => {
  const { account, language } = useAccountContext();
  const text = accountMessages(language);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useField(name, (value) => (value.trim() ? null : text.needName));
  return (
    <form className="ta-task" noValidate onSubmit={(event) => event.preventDefault()}>
      <TextField
        label={text.name}
        name="name"
        autoComplete="name"
        maxLength={100}
        {...field.props}
      />
      <AsyncButton
        type="submit"
        variant="primary"
        action={async () => {
          setProblem(null);
          if (!field.check()) throw new Unfinished();
          await account!.rename(field.value.trim());
          setTimeout(onDone, 900);
        }}
        onError={(error) => {
          if (!(error instanceof Unfinished)) setProblem(explain(error, text));
        }}
        busy={text.saving}
        done={text.savedName}
      >
        {text.save}
      </AsyncButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </form>
  );
};

/** The account part of a settings page. */
export const AccountSection = () => {
  const { account, state } = useAccount();
  const shown = useLastSignedIn(state);
  const text = accountMessages(useAccountContext().language);
  const [failed, setFailed] = useState(false);
  const [naming, setNaming] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!account || !shown) return null;
  const { user, offline } = shown;
  return (
    <Card as="section" className="ta-account">
      <h2 className="t-heading">{text.account}</h2>
      <dl>
        <div>
          <dt>{text.name}</dt>
          <dd>{user.name}</dd>
        </div>
        <div>
          <dt>{text.email}</dt>
          <dd>{user.email}</dd>
        </div>
        <div>
          <dt>{text.server}</dt>
          <dd>{new URL(account.origin).host}</dd>
        </div>
      </dl>
      <Button className="ta-rename" disabled={offline} onClick={() => setNaming(true)}>
        {text.changeName}
      </Button>
      <Sheet open={naming} onOpenChange={setNaming} title={text.changeName}>
        {naming && <Rename name={user.name} onDone={() => setNaming(false)} />}
      </Sheet>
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
