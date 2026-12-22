import type { AccountUser } from '@tupa/account';
import { createFileRoute } from '@tanstack/react-router';
import { Brand, SignInScreen, useAccount, WelcomePage } from '@tupa/account/react';
import { AsyncButton, Button, Checkbox, PageSwitch, Segmented, SwitchRow } from '@tupa/controls';
import type { ConnectionPreview, ConnectionRequest } from '@tupa/schemas/connections';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import { accessFor, type Topic, topics } from '../connect-topics';
import { Footer } from '../frame';
import { useMessages } from '../messages';
import { Picture } from '../picture';

export const Route = createFileRoute('/connect')({ component: Connect });

const artwork = <Picture scene="bridge" />;

/** Where ChatGPT or Claude sends the owner to approve what it may do. */
function Connect() {
  const { account, state } = useAccount();
  // The request stays in the address, so it survives the sign-in.
  const signedOut = state.status === 'signed-out';
  const signedIn = state.status === 'signed-in' && account;
  return (
    <PageSwitch id={signedIn ? 'request' : signedOut ? 'sign-in' : null}>
      {signedOut && (
        <SignInScreen app="Tupa" header={<Brand />} footer={<Footer />} artwork={artwork} />
      )}
      {signedIn && (
        <WelcomePage header={<Brand />} footer={<Footer />} artwork={artwork}>
          <Request client={account.client} user={state.user} />
        </WelcomePage>
      )}
    </PageSwitch>
  );
}

type Loaded =
  | { status: 'loading' | 'invalid' | 'unreachable' }
  | { status: 'ready'; request: ConnectionRequest; preview: ConnectionPreview };

const Request = ({ client, user }: { client: TupaClient; user: AccountUser }) => {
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
    return <Approval client={client} user={user} request={loaded.request} at={loaded.preview} />;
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
const durations = ['7', '30', '90'] as const;

const Approval = ({
  client,
  user,
  request,
  at,
}: {
  client: TupaClient;
  user: AccountUser;
  request: ConnectionRequest;
  at: ConnectionPreview;
}) => {
  const text = useMessages();
  const [chosen, setChosen] = useState<ReadonlySet<Topic>>(new Set());
  const [trip, setTrip] = useState<(typeof tripModes)[number]>('none');
  const [memory, setMemory] = useState(false);
  const [days, setDays] = useState<(typeof durations)[number]>('30');
  const [started, setStarted] = useState(!at.local);
  const [problem, setProblem] = useState('');

  const approve = async () => {
    setProblem('');
    if (!started) return refuse(text.connectConfirmStart);
    if (!chosen.size && trip === 'none') return refuse(text.connectChoose);
    try {
      const { redirectUrl } = await client.approveConnection({
        request,
        zoneId: user.zoneId,
        access: accessFor(chosen),
        apps: trip === 'none' ? [] : [{ app: 'trip', mode: trip }],
        allowMemory: memory,
        expiresInDays: Number(days),
      });
      location.assign(redirectUrl);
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
      <fieldset className="th-topics">
        <legend>{text.connectMayRead}</legend>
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
      </fieldset>
      <SwitchRow checked={memory} onCheckedChange={setMemory}>
        {text.connectMemory}
        <small>{text.connectMemoryHint}</small>
      </SwitchRow>
      <div className="th-duration">
        <span>{text.connectFor}</span>
        <Segmented
          aria-label={text.connectFor}
          value={days}
          onValueChange={setDays}
          items={durations.map((value) => ({ value, label: text.days(Number(value)) }))}
        />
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
