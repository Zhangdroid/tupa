import type { AccountUser } from '@tupa/account';
import { createFileRoute } from '@tanstack/react-router';
import { Brand, SignInScreen, useAccount, WelcomePage } from '@tupa/account/react';
import {
  AsyncButton,
  Button,
  Card,
  Checkbox,
  Ground,
  Grow,
  Headline,
  Icon,
  type IconName,
  PageSwitch,
  Segmented,
  SwitchRow,
  usePrefersDark,
  Words,
} from '@tupa/controls';
import type { ConnectionPreview, ConnectionRequest } from '@tupa/schemas/connections';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { Wall } from '@tupa/scenes/wall';
import { useEffect, useMemo, useState } from 'react';
import { accessFor, type Topic, topics } from '../connect-topics';
import { useOverview } from '../data/use-data';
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
      {signedIn && (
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
  const invalid = loaded.status === 'invalid';
  return (
    <WelcomePage
      header={<Brand />}
      footer={<Footer />}
      artwork={<Picture scene="bridge" />}
      step={loaded.status}
    >
      {loaded.status === 'loading' ? (
        <p role="status">{text.connectChecking}</p>
      ) : (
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
      )}
    </WelcomePage>
  );
};

const tripModes = ['none', 'read', 'write'] as const;
type TripMode = (typeof tripModes)[number];
const durations = { '30': 30, '90': 90, '365': 365, always: null } as const;
type Duration = keyof typeof durations;
const allTopics = Object.keys(topics) as Topic[];
const everything: ReadonlySet<Topic> = new Set(allTopics);
const nothing: ReadonlySet<Topic> = new Set();
const icons = {
  plans: 'calendar',
  tasks: 'check',
  notes: 'notebook',
  people: 'person',
  media: 'photo',
  messages: 'letter',
  fitness: 'kettlebell',
} as const satisfies Record<Topic, IconName>;

/**
 * What the assistant will see, as the windows of a house. A window with its light on is open to it,
 * and everything that is kept behind it is one small lit window. Pressing a window opens or closes it.
 */
const Windows = ({
  user,
  trip,
  chosen,
  onTrip,
  onTopic,
  still,
}: {
  user: AccountUser;
  trip: TripMode;
  chosen: ReadonlySet<Topic>;
  onTrip: () => void;
  onTopic: (topic: Topic) => void;
  /** After the approval nothing can be changed here. */
  still: boolean;
}) => {
  const text = useMessages();
  const dark = usePrefersDark();
  const { overview } = useOverview(user.id, 0);
  const things = useMemo(() => {
    const zones = overview?.inventory.zones ?? [];
    const count = (inside: typeof zones, names: readonly string[]) =>
      inside
        .flatMap(({ types }) => types)
        .reduce((sum, { type, count }) => sum + (names.includes(type) ? count : 0), 0);
    const own = zones.filter(({ id }) => id === user.zoneId);
    return [
      zones.filter(({ header }) => header?.type === 'tupa.trip').length,
      ...allTopics.map((topic) =>
        count(
          own,
          topics[topic].map((name) => `tupa.${name}`),
        ),
      ),
    ];
  }, [overview, user.zoneId]);
  const lamps = useMemo(
    () => [trip === 'none' ? 0 : 1, ...allTopics.map((topic) => (chosen.has(topic) ? 1 : 0))],
    [chosen, trip],
  );
  const items = [
    { id: 'trip', icon: 'suitcase' as IconName, name: 'Trip', can: trip, press: onTrip },
    ...allTopics.map((topic) => ({
      id: topic,
      icon: icons[topic] as IconName,
      name: text.topics[topic].title,
      can: (chosen.has(topic) ? 'read' : 'none') as TripMode,
      press: () => onTopic(topic),
    })),
  ];
  return (
    <Wall className="th-windows" dark={dark} lamps={lamps} things={things} bright={lamps}>
      <div className="t-arches" role="group" aria-label={text.connectIntro}>
        {items.map(({ id, icon, name, can, press }) => (
          <button
            key={id}
            type="button"
            aria-pressed={can !== 'none'}
            data-first={can === 'none' ? undefined : ''}
            disabled={still}
            onClick={press}
          >
            <span className="t-opening" data-opening>
              <Icon name={icon} />
            </span>
            <span className="t-band" data-band>
              {name}
              <small>{can === 'none' ? '\u2013' : text.connectTripModes[can]}</small>
            </span>
          </button>
        ))}
      </div>
    </Wall>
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
  const [chosen, setChosen] = useState(nothing);
  const [trip, setTrip] = useState<TripMode>('none');
  const [memory, setMemory] = useState(false);
  const [duration, setDuration] = useState<Duration>('365');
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
        allowMemory: chosen.size > 0 && memory,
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
  const choose = (next: ReadonlySet<Topic>, search = memory) => {
    setChosen(next);
    setMemory(search);
    setProblem('');
  };
  const chooseTrip = (next: TripMode) => {
    setTrip(next);
    setProblem('');
  };
  const isAll = chosen.size === allTopics.length;
  // The assistant chose its own name, so it must not set the weight of other words.
  const name = at.clientName.replaceAll('*', '');
  return (
    <div className="ta-page">
      <Brand />
      <main className="th-gate" data-page>
        <header>
          <Headline as="h1" of={text.connectTitle(`*${name}*`)} />
          <p className="t-lead">{text.connectIntro}</p>
        </header>
        <div className="th-side">
          <Windows
            user={user}
            trip={trip}
            chosen={chosen}
            still={Boolean(connected)}
            onTrip={() => chooseTrip(trip === 'none' ? 'read' : 'none')}
            onTopic={(topic) => {
              const next = new Set(chosen);
              if (!next.delete(topic)) next.add(topic);
              choose(next);
            }}
          />
          <Ground />
        </div>
        <Card className="ta-form">
          <Grow>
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
                  <div className="th-duration">
                    <span>{text.connectTrip}</span>
                    <Segmented
                      aria-label={text.connectTrip}
                      value={trip}
                      onValueChange={chooseTrip}
                      items={tripModes.map((value) => ({
                        value,
                        label: text.connectTripModes[value],
                      }))}
                    />
                    {trip === 'write' && <small>{text.connectTripHint}</small>}
                  </div>
                  <div className="th-duration th-reads">
                    <span>{text.connectMayRead}</span>
                    <Button
                      aria-pressed={isAll}
                      onClick={() => (isAll ? choose(nothing, false) : choose(everything, true))}
                    >
                      {isAll ? text.connectRestModes.none : text.connectRestModes.all}
                    </Button>
                    {isAll ? (
                      <small>{text.connectAll}</small>
                    ) : chosen.size ? (
                      <ul>
                        {allTopics
                          .filter((topic) => chosen.has(topic))
                          .map((topic) => (
                            <li key={topic}>
                              {text.topics[topic].title}
                              <small>{text.topics[topic].detail}</small>
                            </li>
                          ))}
                      </ul>
                    ) : (
                      <small>{text.connectWindows}</small>
                    )}
                  </div>
                  {chosen.size > 0 && !isAll && (
                    <SwitchRow checked={memory} onCheckedChange={setMemory}>
                      {text.connectMemory}
                      <small>{text.connectMemoryHint}</small>
                    </SwitchRow>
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
              )}
            </div>
          </Grow>
        </Card>
      </main>
      <Footer />
    </div>
  );
};
