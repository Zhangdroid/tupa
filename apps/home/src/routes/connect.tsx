import type { AccountUser } from '@tupa/account';
import { createFileRoute } from '@tanstack/react-router';
import { Brand, SignInScreen, useAccount, WelcomePage } from '@tupa/account/react';
import {
  AsyncButton,
  Button,
  Checkbox,
  Icon,
  PageSwitch,
  Segmented,
  SwitchRow,
  Words,
} from '@tupa/controls';
import type { ConnectionPreview, ConnectionRequest } from '@tupa/schemas/connections';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import { accessFor, type Topic, topics } from '../connect-topics';
import { Footer } from '../frame';
import { useMessages } from '../messages';
import { Picture } from '../picture';

export const Route = createFileRoute('/connect')({ component: Connect });

/** How long the page says that it worked, before the assistant's own page takes over. */
const doneFor = { web: 1600, local: 2600 };

/** Where ChatGPT or Claude sends the owner to approve what it may do. */
function Connect() {
  const { account, state } = useAccount();
  // The request stays in the address, so it survives the sign-in.
  const signedOut = state.status === 'signed-out';
  const signedIn = state.status === 'signed-in' && account;
  const [connected, setConnected] = useState<ConnectionPreview | null>(null);
  const artwork = <Picture scene={connected ? 'city' : 'bridge'} />;
  const finish = (at: ConnectionPreview, redirectUrl: string) => {
    setConnected(at);
    setTimeout(() => location.assign(redirectUrl), doneFor[at.local ? 'local' : 'web']);
  };
  return (
    <PageSwitch id={signedIn ? 'request' : signedOut ? 'sign-in' : null}>
      {signedOut && (
        <SignInScreen app="Tupa" header={<Brand />} footer={<Footer />} artwork={artwork} />
      )}
      {signedIn && (
        <WelcomePage
          header={<Brand />}
          footer={<Footer />}
          artwork={artwork}
          step={connected ? 'connected' : 'request'}
        >
          {connected ? (
            <Connected at={connected} />
          ) : (
            <Request client={account.client} user={state.user} onConnected={finish} />
          )}
        </WelcomePage>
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
  onConnected,
}: {
  client: TupaClient;
  user: AccountUser;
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

  if (loaded.status === 'loading') return <p role="status">{text.connectChecking}</p>;
  if (loaded.status === 'ready')
    return (
      <Approval
        client={client}
        user={user}
        request={loaded.request}
        at={loaded.preview}
        onConnected={onConnected}
      />
    );
  // Never send the browser to an address from a request that failed the check.
  const invalid = loaded.status === 'invalid';
  return (
    <>
      <header>
        <h1 className="t-title">{invalid ? text.connectInvalid : text.connectOffline}</h1>
        <p>{invalid ? text.connectInvalidHint : text.unreachable}</p>
      </header>
      {invalid ? (
        <Button onClick={() => location.assign('/')}>{text.finish}</Button>
      ) : (
        <Button
          variant="primary"
          onClick={() => {
            setLoaded({ status: 'loading' });
            setAttempt(attempt + 1);
          }}
        >
          {text.tryAgain}
        </Button>
      )}
    </>
  );
};

const tripModes = ['none', 'read', 'write'] as const;
const restModes = ['none', 'all', 'some'] as const;
const durations = { '30': 30, '90': 90, '365': 365, always: null } as const;
type Duration = keyof typeof durations;
const everything = new Set(Object.keys(topics) as Topic[]);

const Approval = ({
  client,
  user,
  request,
  at,
  onConnected,
}: {
  client: TupaClient;
  user: AccountUser;
  request: ConnectionRequest;
  at: ConnectionPreview;
  onConnected: (at: ConnectionPreview, redirectUrl: string) => void;
}) => {
  const text = useMessages();
  const [chosen, setChosen] = useState<ReadonlySet<Topic>>(new Set());
  const [trip, setTrip] = useState<(typeof tripModes)[number]>('none');
  const [rest, setRest] = useState<(typeof restModes)[number]>('none');
  const [memory, setMemory] = useState(false);
  const [duration, setDuration] = useState<Duration>('365');
  const [started, setStarted] = useState(!at.local);
  const [problem, setProblem] = useState('');

  const approve = async () => {
    setProblem('');
    if (!started) return refuse(text.connectConfirmStart);
    const read = { none: new Set<Topic>(), all: everything, some: chosen }[rest];
    if (rest === 'some' && !read.size) return refuse(text.connectChooseSome);
    if (!read.size && trip === 'none') return refuse(text.connectChoose);
    try {
      const { redirectUrl } = await client.approveConnection({
        request,
        zoneId: user.zoneId,
        access: accessFor(read),
        apps: trip === 'none' ? [] : [{ app: 'trip', mode: trip }],
        allowMemory: rest === 'all' || (rest === 'some' && memory),
        expiresInDays: durations[duration],
      });
      // Let the button confirm first.
      setTimeout(() => onConnected(at, redirectUrl), 500);
    } catch (error) {
      setProblem(
        error instanceof CloudError && error.status < 500 ? text.setupFailed : text.unreachable,
      );
      throw error;
    }
  };
  const refuse = (message: string) => {
    setProblem(message);
    throw Error(message);
  };
  return (
    <>
      <header>
        <h1 className="t-title">{text.connectTitle(at.clientName)}</h1>
        <p>{text.connectIntro}</p>
      </header>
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
      <div className="th-duration">
        <span>{text.connectTrip}</span>
        <Segmented
          aria-label={text.connectTrip}
          value={trip}
          onValueChange={(value) => {
            setTrip(value);
            setProblem('');
          }}
          items={tripModes.map((value) => ({ value, label: text.connectTripModes[value] }))}
        />
        <small>{text.connectTripHint}</small>
      </div>
      <div className="th-duration">
        <span>{text.connectMayRead}</span>
        <Segmented
          aria-label={text.connectMayRead}
          value={rest}
          onValueChange={(value) => {
            setRest(value);
            setProblem('');
          }}
          items={restModes.map((value) => ({ value, label: text.connectRestModes[value] }))}
        />
        {rest === 'all' && <small>{text.connectAll}</small>}
      </div>
      {rest === 'some' && (
        <fieldset className="th-topics" aria-label={text.connectMayRead}>
          {(Object.keys(topics) as Topic[]).map((topic) => (
            <Checkbox
              key={topic}
              checked={chosen.has(topic)}
              onCheckedChange={(on) => {
                const next = new Set(chosen);
                if (on) next.add(topic);
                else next.delete(topic);
                setChosen(next);
                setProblem('');
              }}
            >
              {text.topics[topic].title}
              <small>{text.topics[topic].detail}</small>
            </Checkbox>
          ))}
          <SwitchRow checked={memory} onCheckedChange={setMemory}>
            {text.connectMemory}
            <small>{text.connectMemoryHint}</small>
          </SwitchRow>
        </fieldset>
      )}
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
  );
};
