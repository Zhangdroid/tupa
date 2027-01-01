import type { AccountUser } from '@tupa/account';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { Brand, connectionsOf, SignInScreen, useAccount, WelcomePage } from '@tupa/account/react';
import {
  AsyncButton,
  Button,
  Card,
  Checkbox,
  Ground,
  Grow,
  Headline,
  Icon,
  PageSwitch,
  Segmented,
  SwitchRow,
  Words,
} from '@tupa/controls';
import type { ConnectionPreview, ConnectionRequest } from '@tupa/schemas/connections';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { AccessTable, AccessWall, wordsOf } from '../ui/access';
import {
  allowedBy,
  changed,
  choiceOf,
  type Choice,
  isEmpty,
  nothing,
  readsTopics,
} from '../core/connect-topics';
import { Footer } from '../ui/frame';
import { useMessages } from '../core/messages';
import { useLanguage } from '../core/preferences';
import { Picture } from '../ui/picture';

export const Route = createFileRoute('/connect')({ component: Connect });

/** How long the page says that it worked, before the assistant's own page takes over. */
const doneFor = { web: 1600, local: 2600 };

/**
 * Where ChatGPT or Claude sends the owner to approve what it may do. With `?change=` and the ID of
 * one that is connected, the owner changes it here later.
 */
function Connect() {
  const { account, state } = useAccount();
  const change = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get(
    'change',
  );
  // The request stays in the address, so it survives the sign-in.
  const signedOut = state.status === 'signed-out';
  const signedIn = state.status === 'signed-in' && account;
  const [connected, setConnected] = useState<ConnectionPreview | null>(null);
  const finish = (at: ConnectionPreview, redirectUrl: string) => {
    setConnected(at);
    setTimeout(() => location.assign(redirectUrl), doneFor[at.local ? 'local' : 'web']);
  };
  return (
    <PageSwitch id={signedIn ? 'request' : signedOut ? 'sign-in' : null}>
      {signedOut && (
        <SignInScreen
          app="Tupa"
          header={<Brand />}
          footer={<Footer />}
          artwork={<Picture scene="bridge" />}
        />
      )}
      {signedIn && change && <Change client={account.client} user={state.user} appId={change} />}
      {signedIn && !change && (
        <Request
          client={account.client}
          user={state.user}
          connected={connected}
          onConnected={finish}
        />
      )}
    </PageSwitch>
  );
}

type Loaded =
  | { status: 'loading' | 'invalid' | 'unreachable' }
  | { status: 'ready'; request: ConnectionRequest; preview: ConnectionPreview };

/** The assistant's address opens next. For a program on this device that is a bare page, so say so. */
const Connected = ({ at }: { at: ConnectionPreview }) => {
  const text = useMessages();
  return (
    <div className="th-connected" role="status">
      <Icon name="check" className="t-draw" />
      <h1 className="t-title">
        <Words of={text.connectedTitle(at.clientName.replaceAll('*', ''))} />
      </h1>
      <p>{at.local ? text.connectedLocal(at.clientName) : text.connectedWeb(at.clientName)}</p>
    </div>
  );
};

const Request = ({
  client,
  user,
  connected,
  onConnected,
}: {
  client: TupaClient;
  user: AccountUser;
  connected: ConnectionPreview | null;
  onConnected: (at: ConnectionPreview, redirectUrl: string) => void;
}) => {
  const text = useMessages();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    // The server checks every field. A repeated or forged one is refused there.
    const request = Object.fromEntries(new URLSearchParams(location.search)) as ConnectionRequest;
    client.previewConnection(request).then(
      (preview) => current && setLoaded({ status: 'ready', request, preview }),
      (error: unknown) =>
        current &&
        setLoaded({
          status: error instanceof CloudError && error.status < 500 ? 'invalid' : 'unreachable',
        }),
    );
    return () => {
      current = false;
    };
  }, [attempt, client]);

  if (loaded.status === 'ready')
    return (
      <Approval
        client={client}
        user={user}
        request={loaded.request}
        at={loaded.preview}
        connected={connected}
        onConnected={onConnected}
      />
    );
  // Never send the browser to an address from a request that failed the check.
  return (
    <Waiting
      status={loaded.status}
      title={text.connectInvalid}
      hint={text.connectInvalidHint}
      onRetry={() => {
        setLoaded({ status: 'loading' });
        setAttempt(attempt + 1);
      }}
    />
  );
};

/** The page before there is something to choose, or when there is nothing. */
const Waiting = ({
  status,
  title,
  hint,
  onRetry,
}: {
  status: 'loading' | 'invalid' | 'unreachable';
  /** What to say when it is not valid. */
  title: string;
  hint: string;
  onRetry: () => void;
}) => {
  const text = useMessages();
  const invalid = status === 'invalid';
  return (
    <WelcomePage
      header={<Brand />}
      footer={<Footer />}
      artwork={<Picture scene="bridge" />}
      step={status}
    >
      {status === 'loading' ? (
        <p role="status">{text.connectChecking}</p>
      ) : (
        <>
          <header>
            <h1 className="t-title">{invalid ? title : text.connectOffline}</h1>
            <p>{invalid ? hint : text.unreachable}</p>
          </header>
          {invalid ? (
            <Button onClick={() => location.assign('/')}>{text.finish}</Button>
          ) : (
            <Button variant="primary" onClick={onRetry}>
              {text.tryAgain}
            </Button>
          )}
        </>
      )}
    </WelcomePage>
  );
};

const durations = { '30': 30, '90': 90, '365': 365, always: null } as const;
type Duration = keyof typeof durations;

const failureOf = (error: unknown, text: ReturnType<typeof useMessages>) =>
  error instanceof CloudError && error.status < 500 ? text.setupFailed : text.unreachable;

/** The house on one side, and on the other what may be chosen. */
const Gate = ({
  user,
  title,
  choice,
  still = false,
  onChoice,
  children,
}: {
  user: AccountUser;
  title: string;
  choice: Choice;
  /** After the approval nothing can be changed here. */
  still?: boolean;
  onChoice: (next: Choice) => void;
  children: ReactNode;
}) => (
  <div className="ta-page">
    <Brand />
    <div className="th-gate" data-page>
      <header>
        <Headline as="h1" of={title} />
        <p className="t-lead">{useMessages().connectIntro}</p>
      </header>
      <div className="th-side">
        <AccessWall user={user} choice={choice} still={still} onChoice={onChoice} />
        <Ground />
      </div>
      <Card className="ta-form">
        <Grow>{children}</Grow>
      </Card>
    </div>
    <Footer />
  </div>
);

/** Every part with what it may do there, and the search that reaches over all of them. */
const Access = ({ choice, onChoice }: { choice: Choice; onChoice: (next: Choice) => void }) => {
  const text = useMessages();
  return (
    <>
      <AccessTable choice={choice} onChoice={onChoice} />
      {readsTopics(choice) && (
        <SwitchRow
          checked={choice.memory}
          onCheckedChange={(memory) => onChoice({ ...choice, memory })}
        >
          {text.connectMemory}
          <small>{text.connectMemoryHint}</small>
        </SwitchRow>
      )}
    </>
  );
};

const Approval = ({
  client,
  user,
  request,
  at,
  connected,
  onConnected,
}: {
  client: TupaClient;
  user: AccountUser;
  request: ConnectionRequest;
  at: ConnectionPreview;
  connected: ConnectionPreview | null;
  onConnected: (at: ConnectionPreview, redirectUrl: string) => void;
}) => {
  const text = useMessages();
  const [choice, setChoice] = useState(nothing);
  const [duration, setDuration] = useState<Duration>('365');
  const [started, setStarted] = useState(!at.local);
  const [problem, setProblem] = useState('');

  const refuse = (message: string) => {
    setProblem(message);
    throw Error(message);
  };
  const approve = async () => {
    setProblem('');
    if (!started) return refuse(text.connectConfirmStart);
    if (isEmpty(choice)) return refuse(text.connectChoose);
    try {
      const { redirectUrl } = await client.approveConnection({
        ...allowedBy(choice),
        request,
        zoneId: user.zoneId,
        expiresInDays: durations[duration],
      });
      // Let the button confirm first.
      setTimeout(() => onConnected(at, redirectUrl), 500);
    } catch (error) {
      setProblem(failureOf(error, text));
      throw error;
    }
  };
  const choose = (next: Choice) => {
    setChoice(next);
    setProblem('');
  };
  // The assistant chose its own name, so it must not set the weight of other words.
  const name = at.clientName.replaceAll('*', '');
  return (
    <Gate
      user={user}
      title={text.connectTitle(`*${name}*`)}
      choice={choice}
      still={Boolean(connected)}
      onChoice={choose}
    >
      <div key={connected ? 'connected' : 'request'} className="ta-step">
        {connected ? (
          <Connected at={connected} />
        ) : (
          <>
            <dl className="th-recipient">
              <dt>{text.connectSendsTo}</dt>
              <dd>{at.redirectHost}</dd>
            </dl>
            <p className="th-hint">{at.local ? text.connectLocal : text.connectUnverified}</p>
            {at.local && (
              <Checkbox checked={started} onCheckedChange={setStarted}>
                {text.connectStarted}
              </Checkbox>
            )}
            <Access choice={choice} onChoice={choose} />
            <div className="th-duration">
              <span>{text.connectFor}</span>
              <Segmented
                aria-label={text.connectFor}
                value={duration}
                onValueChange={setDuration}
                items={(Object.keys(durations) as Duration[]).map((value) => ({
                  value,
                  label: text.connectDurations[value],
                }))}
              />
              <small>{text.connectEnd}</small>
            </div>
            <p className="ta-problem" role="alert">
              {problem}
            </p>
            <AsyncButton
              variant="primary"
              action={approve}
              busy={text.connectAllowing}
              done={text.connectAllowed}
            >
              {text.connectAllow}
            </AsyncButton>
            <Button variant="ghost" onClick={() => location.assign(at.denyUrl)}>
              {text.connectDeny}
            </Button>
          </>
        )}
      </div>
    </Gate>
  );
};

type Known = { name: string };

/** The same choice for an assistant that is connected already. */
const Change = ({
  client,
  user,
  appId,
}: {
  client: TupaClient;
  user: AccountUser;
  appId: string;
}) => {
  const text = useMessages();
  const router = useRouter();
  const navigate = useNavigate();
  const [status, setStatus] = useState<'loading' | 'invalid' | 'unreachable'>('loading');
  const [known, setKnown] = useState<Known | null>(null);
  const [said, setSaid] = useState<string[]>();
  const [before, setBefore] = useState(nothing);
  const [choice, setChoice] = useState(nothing);
  const list = new Intl.ListFormat(useLanguage(), { type: 'conjunction' });
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    client.authorizations().then(
      ({ apps }) => {
        if (!current) return;
        const grants = apps.find((app) => app.appId === appId)?.grants ?? [];
        const [one] = connectionsOf({ apps: [{ appId, grants }] });
        if (!one) return setStatus('invalid');
        setKnown({ name: one.name });
        setBefore(choiceOf(grants));
        setChoice(choiceOf(grants));
      },
      () => current && setStatus('unreachable'),
    );
    return () => {
      current = false;
    };
  }, [appId, attempt, client]);

  const leave = useCallback(() => {
    if (router.history.canGoBack()) router.history.back();
    else void navigate({ to: '/settings', replace: true });
  }, [navigate, router]);
  useEffect(() => {
    if (!said) return;
    // Someone who has left by then must not be sent back once more.
    const timer = setTimeout(leave, doneFor.local);
    return () => clearTimeout(timer);
  }, [leave, said]);

  if (!known)
    return (
      <Waiting
        status={status}
        title={text.connectGone}
        hint={text.connectGoneHint}
        onRetry={() => {
          setStatus('loading');
          setAttempt(attempt + 1);
        }}
      />
    );
  const name = known.name.replaceAll('*', '');
  const save = async () => {
    setProblem('');
    if (isEmpty(choice)) {
      setProblem(text.connectChooseOrEnd);
      throw Error(text.connectChooseOrEnd);
    }
    try {
      await client.changeConnection(appId, allowedBy(choice));
      const { given, taken, readOnly } = changed(before, choice);
      const names = (of: typeof given) => list.format(of.map((part) => wordsOf(part, text).title));
      const now = [
        taken.length && text.connectTaken(name, names(taken)),
        readOnly && text.connectReadOnly(name),
        given.length && text.connectGiven(name, names(given)),
      ].filter((line) => typeof line === 'string');
      // Let the button confirm first, then say what is different now, long enough to read it.
      setTimeout(() => {
        if (!now.length) return leave();
        setSaid(now);
      }, 700);
    } catch (error) {
      setProblem(failureOf(error, text));
      throw error;
    }
  };
  return (
    <Gate
      user={user}
      title={text.connectChange(`*${name}*`)}
      choice={choice}
      still={Boolean(said)}
      onChoice={(next) => {
        setChoice(next);
        setProblem('');
      }}
    >
      <div key={said ? 'saved' : 'choice'} className="ta-step">
        {said ? (
          <div className="th-connected" role="status">
            <Icon name="check" className="t-draw" />
            {said.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        ) : (
          <>
            <Access choice={choice} onChoice={setChoice} />
            <p className="ta-problem" role="alert">
              {problem}
            </p>
            <AsyncButton
              variant="primary"
              action={save}
              busy={text.connectSaving}
              done={text.connectSaved}
            >
              {text.connectSave}
            </AsyncButton>
            <Button variant="ghost" onClick={leave}>
              {text.connectCancel}
            </Button>
          </>
        )}
      </div>
    </Gate>
  );
};
