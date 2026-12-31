import { appOf, type InstalledApp } from '@tupa/app-web/apps';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { AccountAvatar, Brand, SignInScreen, useAccount, useRegion } from '@tupa/account/react';
import { AssistantButton } from '@tupa/assistant';
import { Card, Icon, PageSwitch } from '@tupa/controls';
import type { SceneName } from '@tupa/scenes';
import house from '@tupa/scenes/views/arch.svg';
import { type ReactNode, useEffect, useState } from 'react';
import { thingsIn } from '../data/kinds';
import { useWords } from '../data/words';
import { Footer } from '../frame';
import { tripAhead, useInventory } from '../glance';
import { useStandings, wordsFor } from '../standing';
import { useMessages } from '../messages';
import { LivingPicture, Picture } from '../picture';
import { useLanguage } from '../preferences';
import { ServerLine, ServerNotice, useServerStatus } from '../server/status';
import { useServer } from '../setup-state';
import { AssistantSheet, DeviceSheet, onPhone, useAssistantNames, useAssistants } from '../sheets';

export const Route = createFileRoute('/')({ component: Home });

function Home() {
  const { state } = useAccount();
  const server = useServer();
  const navigate = useNavigate();
  const signedOut = state.status === 'signed-out';
  const waiting = signedOut && server?.open === true;
  useEffect(() => {
    if (waiting) void navigate({ to: '/setup', replace: true });
  }, [navigate, waiting]);
  // `null` is a server that did not answer. Signing in explains why.
  const signIn = signedOut && (server === null || server?.open === false);
  return (
    <PageSwitch id={state.status === 'signed-in' ? 'apps' : signIn ? 'sign-in' : null}>
      {state.status === 'signed-in' && <Apps user={state.user} />}
      {signIn && (
        <SignInScreen
          app="Tupa"
          header={<Brand />}
          footer={<Footer />}
          artwork={<Picture scene="coast" />}
        />
      )}
    </PageSwitch>
  );
}

/** The picture and the greeting follow the time of day. */
const partOfDay = (
  hour: number,
): { greeting: 'morning' | 'afternoon' | 'evening'; scene: SceneName } =>
  hour >= 5 && hour < 12
    ? { greeting: 'morning', scene: 'coast' }
    : hour >= 12 && hour < 18
      ? { greeting: 'afternoon', scene: 'mountain' }
      : { greeting: 'evening', scene: 'city' };

/** Kept for the next visit to this page, so its cards are there from the first frame. */
let lastApps: InstalledApp[] | null = null;

const Apps = ({ user }: { user: { id: string; name: string } }) => {
  const text = useMessages();
  const language = useLanguage();
  const region = useRegion(language);
  const words = useWords([]);
  const data = words.text;
  const inventory = useInventory(user.id);
  const phone = onPhone() ? text.otherDevice : text.phone;
  const navigate = useNavigate();
  const [apps, setApps] = useState(lastApps);
  const [sheet, setSheet] = useState<'phone' | 'assistant' | null>(null);
  const { isAdmin, status, problems } = useServerStatus();
  const [now] = useState(() => new Date());
  // A moment later the server has said what there is, and no card has to grow. A slow one is not waited for.
  const [isLate, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 1000);
    return () => clearTimeout(timer);
  }, []);
  const { greeting, scene } = partOfDay(now.getHours());
  const assistants = useAssistants();
  const letIn = useAssistantNames();
  useEffect(() => {
    fetch('/apps.json')
      .then((response) => (response.ok ? (response.json() as Promise<InstalledApp[]>) : []))
      .then(
        (installed) => setApps((lastApps = installed)),
        () => setApps([]),
      );
  }, []);
  const zones = inventory?.zones ?? [];
  /** The apps that have something of this person. The others can say at once what they are for. */
  const used = new Set(
    zones.flatMap(({ types }) => types.map(({ type }) => appOf({ type, id: '' }).path)),
  );
  const cards = inventory === undefined && !isLate ? null : apps;
  const things = zones.reduce((sum, zone) => sum + thingsIn(zone), 0);
  const bytes = zones.reduce((sum, zone) => sum + zone.bytes, 0);
  const standings = useStandings(user, inventory, apps, region);
  const kept = things > 0 && data.kept(things);
  // The translation controls word order and any suffix after the name.
  const [before = '', after] = text.greetings[greeting]('\uFFFC').split('\uFFFC');
  /** What matters in an app right now, for the apps that have such a thing. */
  const standing = (path: string) => {
    const trip = path === 'trip' && tripAhead(zones);
    if (trip)
      return [
        trip.title,
        trip.day
          ? data.tripDay(trip.day, trip.of!)
          : new Intl.RelativeTimeFormat(region, { numeric: 'auto' }).format(trip.days!, 'day'),
      ];
    const known = standings?.[path];
    return known && wordsFor(known, { text: text.standing, words, language, region });
  };
  return (
    <div className="ta-page th-home">
      <Brand app="">
        <div className="th-corner">
          <AssistantButton />
          <AccountAvatar
            label={text.settings}
            href="/settings"
            onClick={() => void navigate({ to: '/settings' })}
          />
        </div>
      </Brand>
      <div className="th-main">
        <header className="th-hero">
          <div data-page>
            <p>
              {now.toLocaleDateString(language, { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
            <h1>
              <span>{before.trimEnd()}</span>
              {before.slice(before.trimEnd().length)}
              <wbr />
              <strong>{user.name}</strong>
              {after}
            </h1>
          </div>
          <LivingPicture first={scene} className="th-hero-scene" />
        </header>
        <ServerNotice status={status} />
        <section aria-label={text.apps} className="th-apps" data-page>
          {!cards && <span data-soon hidden />}
          {cards?.map((app) => (
            <a key={app.path} href={`/${app.path}/`}>
              <Card>
                <img src={`/${app.path}/icon.svg`} alt="" width="40" height="40" />
                <h2 className="t-heading">{app.names?.[language] ?? app.name}</h2>
                <Glance
                  waits={
                    inventory === undefined ||
                    (used.has(app.path) && !standings && app.path !== 'trip')
                  }
                  now={standing(app.path)}
                >
                  {app.about?.[language] ?? app.about?.en}
                </Glance>
                <Icon name="down" />
              </Card>
            </a>
          ))}
          {cards?.length === 0 && (
            <div className="th-empty">
              <h2 className="t-heading">{text.noApps}</h2>
              <p>{text.noAppsHint}</p>
            </div>
          )}
          {cards && (
            <Link to="/data">
              <Card>
                <span className="th-data-icon">
                  <img src={house} alt="" width="20" height="27" />
                </span>
                <h2 className="t-heading">{data.entrance}</h2>
                <Glance
                  waits={inventory === undefined}
                  now={
                    kept
                      ? [kept, text.storageAccess(bytes > 0 ? words.bytes(bytes) : undefined)]
                      : undefined
                  }
                >
                  {data.entranceHint}
                </Glance>
                <Icon name="down" />
              </Card>
            </Link>
          )}
        </section>
      </div>
      {/* They stand below the apps, so they wait for them and are not pushed down. */}
      {apps && (
        <section className="th-tools" aria-label={text.tools} data-page>
          <Tool
            icon="phone"
            title={phone}
            hint={text.phoneHint}
            action={text.showCode}
            onOpen={() => setSheet('phone')}
          />
          {/* Whoever has one connected comes here for it, not to connect it again. */}
          {assistants && letIn.length > 0 && (
            <Tool
              icon="assistant"
              title={text.assistants}
              hint={letIn.join(', ')}
              connected
              action={text.changeAssistants}
              onOpen={() => void navigate({ to: '/settings', hash: 'connections' })}
            />
          )}
          {assistants && !letIn.length && (
            <Tool
              icon="assistant"
              title={text.assistant}
              hint={text.assistantHint}
              action={text.showAddress}
              onOpen={() => setSheet('assistant')}
            />
          )}
          {isAdmin && <ServerLine status={status} problems={problems} />}
        </section>
      )}
      {apps && <Footer />}
      <DeviceSheet
        open={sheet === 'phone'}
        onOpenChange={(open) => setSheet(open ? 'phone' : null)}
      />
      <AssistantSheet
        open={sheet === 'assistant'}
        onOpenChange={(open) => setSheet(open ? 'assistant' : null)}
      />
    </div>
  );
};

/** How things stand in an app, or what it is for while there is nothing to tell. */
const Glance = ({
  waits,
  now,
  children,
}: {
  waits: boolean;
  now: readonly (string | undefined)[] | undefined;
  children: ReactNode;
}) =>
  now ? (
    <p>
      <strong>{now[0]}</strong> {now[1]}
    </p>
  ) : waits ? (
    // The room of two lines, so that no card changes its height when they arrive.
    <p data-waits aria-hidden="true">
      <strong>{'\u00a0'}</strong> {'\u00a0'}
    </p>
  ) : (
    <p>{children}</p>
  );

const Tool = ({
  icon,
  title,
  hint,
  action,
  onOpen,
  connected,
}: {
  icon: 'phone' | 'assistant';
  title: string;
  hint: string;
  action: string;
  onOpen: () => void;
  connected?: boolean;
}) => (
  <button type="button" className="th-tool" onClick={onOpen}>
    <Icon name={icon} />
    <span>{title}</span>
    <span className="th-detail">{connected ? hint : action}</span>
    <span className="th-extra">{connected ? action : hint}</span>
  </button>
);
