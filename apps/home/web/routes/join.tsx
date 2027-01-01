import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Brand, RecoveryCodes, SignInScreen, useAccount, WelcomePage } from '@tupa/account/react';
import { AsyncButton, Button, PageSwitch } from '@tupa/controls';
import type { JoinPreview } from '@tupa/schemas/members';
import { CloudError, TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import { CreateAccount, explain, Heading } from '../ui/create-account';
import { Footer } from '../ui/frame';
import { useMessages } from '../core/messages';
import { Gate } from '../ui/gate';

export const Route = createFileRoute('/join')({ component: Join });

const storageKey = 'tupa.join';

/** The secret leaves the address at once, and stays in this tab for a reload. */
const readSecret = () => {
  const secret = location.hash.slice(1);
  if (!secret) return sessionStorage.getItem(storageKey);
  sessionStorage.setItem(storageKey, secret);
  history.replaceState(history.state, '', '/join');
  return secret;
};

type Loaded = JoinPreview | 'invalid' | 'unreachable' | null;
type Step = 'invitation' | 'sign-in' | 'codes';

/** Where an invitation leads: into one trip, or whatever else someone shares, with an account. */
function Join() {
  const text = useMessages();
  const navigate = useNavigate();
  const { account, state } = useAccount();
  const [secret] = useState(readSecret);
  const [preview, setPreview] = useState<Loaded>(secret ? null : 'invalid');
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState<Step>('invitation');
  // Creating an account signs in too. The page stays until its last step is done.
  const [creating, setCreating] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (!account || !secret) return;
    let current = true;
    // Its own client: a sign-in that ends now would cancel a request of the account's client.
    const client = new TupaClient(account.origin, undefined, (url, init) => fetch(url, init));
    client.previewJoin(secret).then(
      (value) => current && setPreview(value),
      (error: unknown) =>
        current &&
        setPreview(error instanceof CloudError && error.status < 500 ? 'invalid' : 'unreachable'),
    );
    return () => {
      current = false;
    };
  }, [account, attempt, secret]);

  /** Joining twice is fine, so this also opens the trip for someone who has just joined. */
  const enter = async () => {
    const { app, zoneId } = await account!.client.join(secret!);
    sessionStorage.removeItem(storageKey);
    setEntered(true);
    // Long enough to see the door open.
    setTimeout(() => location.replace(`/${app}/?join=${encodeURIComponent(zoneId)}`), 1100);
  };
  const enterOrShow = () =>
    enter().catch(() => {
      // They have an account now. The invitation shows the button for another try.
      setCreating(false);
      setStep('invitation');
    });

  const signedIn = state.status === 'signed-in' && !creating;
  const ready = preview !== null && state.status !== 'loading';
  const known = typeof preview === 'object' && preview;
  // Shut when the invitation is over, ajar while it waits, and wide open for whoever is in.
  const door = !ready ? 0.12 : !known ? 0 : entered ? 1 : creating || step === 'codes' ? 0.7 : 0.34;
  const page = { header: <Brand />, footer: <Footer />, artwork: <Gate open={door} /> };
  if (known && step === 'sign-in' && !signedIn)
    return (
      <SignInScreen
        app="Tupa"
        {...page}
        notice={notice}
        action={
          known.newAccounts && (
            <Button variant="ghost" onClick={() => setStep('invitation')}>
              {text.joinNewAccount}
            </Button>
          )
        }
      />
    );
  const label = known ? plain(known.label) : '';
  const invites = known
    ? text.joinIntro(known.inviter.name.trim() || text.joinSomeone, known.role === 'view')
    : '';
  const inApp = known && hasApp(known.app) && (
    <Button
      variant="ghost"
      onClick={() => location.assign(appAddress(known.app, account!.origin, secret!))}
    >
      {text.joinInApp}
    </Button>
  );
  const view = !ready
    ? null
    : !known
      ? 'ended'
      : step === 'codes'
        ? 'codes'
        : signedIn
          ? 'join'
          : 'account';
  return (
    <PageSwitch id={view}>
      {view && (
        <WelcomePage {...page} step={view}>
          {view === 'ended' && (
            <>
              <Heading
                title={preview === 'invalid' ? text.joinInvalid : text.connectOffline}
                intro={preview === 'invalid' ? text.joinInvalidHint : text.unreachable}
              />
              <Button
                variant="primary"
                onClick={() => {
                  if (preview === 'invalid') return void navigate({ to: '/', replace: true });
                  setPreview(null);
                  setAttempt((count) => count + 1);
                }}
              >
                {preview === 'invalid' ? text.finish : text.tryAgain}
              </Button>
            </>
          )}
          {view === 'codes' && (
            <>
              <Heading title={text.codesTitle} intro={text.codesIntro} />
              <RecoveryCodes
                codes={codes}
                onSaved={enterOrShow}
                wait={{ busy: text.joining, done: text.joined }}
              />
            </>
          )}
          {view === 'join' && state.status === 'signed-in' && (
            <>
              <Heading title={text.joinTitle(label)} intro={invites} />
              <p className="th-hint">{text.joinAs(state.user.name || state.user.email)}</p>
              <JoinButton action={enter} />
              {inApp}
            </>
          )}
          {view === 'account' && known && !known.newAccounts && (
            <>
              <Heading title={text.joinTitle(label)} intro={invites} />
              <p className="th-hint">{text.joinSignInOnly}</p>
              <Button variant="primary" onClick={() => setStep('sign-in')}>
                {text.signIn}
              </Button>
              {inApp}
            </>
          )}
          {view === 'account' && known && known.newAccounts && (
            <>
              <CreateAccount
                title={text.joinTitle(label)}
                intro={() => invites + text.joinAccount}
                invitation={{ join: secret! }}
                done={text.joined}
                onStart={() => setCreating(true)}
                onRefused={(code) => {
                  setCreating(false);
                  if (code === 'registration_conflict') {
                    setNotice(text.joinTaken);
                    setStep('sign-in');
                  } else if (code === 'invalid_invite') setPreview('invalid');
                  else return false;
                  return true;
                }}
                leaves
                onCreated={enterOrShow}
                onCreatedWithPasskey={(recoveryCodes) => {
                  setCodes(recoveryCodes);
                  setStep('codes');
                }}
              />
              <Button
                variant="ghost"
                onClick={() => {
                  setNotice('');
                  setStep('sign-in');
                }}
              >
                {text.joinHaveAccount}
              </Button>
              {inApp}
            </>
          )}
        </WelcomePage>
      )}
    </PageSwitch>
  );
}

const JoinButton = ({ action }: { action: () => Promise<void> }) => {
  const text = useMessages();
  const [problem, setProblem] = useState('');
  return (
    <>
      <AsyncButton
        variant="primary"
        action={() => {
          setProblem('');
          return action();
        }}
        onError={(error) =>
          setProblem(
            error instanceof CloudError && error.message === 'invalid_invite'
              ? text.joinInvalid
              : explain(error, text),
          )
        }
        busy={text.joining}
        done={text.joined}
        stays
      >
        {text.joinButton}
      </AsyncButton>
      <p className="ta-problem" role="alert">
        {problem}
      </p>
    </>
  );
};

/** Asterisks mark the main words of a headline, so a name cannot have its own. */
const plain = (label: string) => label.replaceAll('*', '');

const isAndroid = () => /Android/.test(navigator.userAgent);
/** The apps that people can install on Android. */
const ON_ANDROID = ['trip'];
const hasApp = (app: string) =>
  isAndroid() ? ON_ANDROID.includes(app) : /iPhone|iPod/.test(navigator.userAgent);
/** Each app has its own scheme, so that the phone opens the one that the invitation is for. */
const appAddress = (app: string, server: string, secret: string) => {
  const query = new URLSearchParams({ server, secret });
  if (!isAndroid()) return `tupa-${app}://join?${query}`;
  // Android can say where to go when the app is missing, instead of doing nothing.
  const otherwise = encodeURIComponent('https://tupa.one/apps');
  return `intent://join?${query}#Intent;scheme=tupa-${app};package=one.tupa.${app};S.browser_fallback_url=${otherwise};end`;
};
