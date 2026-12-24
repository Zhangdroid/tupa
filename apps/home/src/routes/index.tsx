import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
  AccountAvatar,
  Brand,
  DemoOnlyHere,
  SignInScreen,
  useAccount,
  useRegion,
} from '@tupa/account/react';
import { AssistantButton } from '@tupa/assistant';
import { AsyncButton, Button, Card, Ground, Icon, PageSwitch, Sheet } from '@tupa/controls';
import type { SceneName } from '@tupa/scenes';
import house from '@tupa/scenes/views/arch.svg';
import { type ReactNode, useEffect, useState } from 'react';
import { thingsIn } from '../data/kinds';
import { useWords } from '../data/words';
import { Footer } from '../frame';
import { tripAhead, useInventory } from '../glance';
import { useMessages } from '../messages';
import { onlyHere, PhoneCode } from '../pairing';
import { LivingPicture, Picture } from '../picture';
import { useLanguage } from '../preferences';
import { ServerLine, ServerNotice, useServerStatus } from '../server/status';
import { useServer } from '../setup-state';

export const Route = createFileRoute('/')({ component: Home });

/** Written by scripts/build-web.mjs from the apps that were built. */
interface InstalledApp {
  path: string;
  name: string;
  names?: Record<string, string>;
  /** One sentence for each language. */
  about?: Record<string, string>;
}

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

/** Whether the owner can connect ChatGPT or Claude. A server without that answers 404. */
const useAssistants = () => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    fetch('/.well-known/oauth-authorization-server').then(
      (response) =>
        setReady(response.ok && /json/.test(response.headers.get('Content-Type') ?? '')),
      () => {},
    );
  }, []);
  return ready;
};

/** Kept for the next visit to this page, so its cards are there from the first frame. */
let lastApps: InstalledApp[] | null = null;

/** The code is for another device, so a phone does not offer it for itself. */
const onPhone = () => matchMedia('(pointer: coarse) and (max-width: 600px)').matches;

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
  const { greeting, scene } = partOfDay(now.getHours());
  const assistants = useAssistants();
  useEffect(() => {
    fetch('/apps.json')
      .then((response) => (response.ok ? (response.json() as Promise<InstalledApp[]>) : []))
      .then(
        (installed) => setApps((lastApps = installed)),
        () => setApps([]),
      );
  }, []);
  const zones = inventory?.zones ?? [];
  const things = zones.reduce((sum, zone) => sum + thingsIn(zone), 0);
  const bytes = zones.reduce((sum, zone) => sum + zone.bytes, 0);
  const kept = things > 0 && data.kept(things, bytes > 0 ? words.bytes(bytes) : undefined);
  /** What matters in an app right now, for the apps that have such a thing. */
  const standing = (path: string) => {
    const trip = path === 'trip' && tripAhead(zones);
    if (!trip) return;
    return [
      trip.title,
      trip.day
        ? data.tripDay(trip.day, trip.of!)
        : new Intl.RelativeTimeFormat(region, { numeric: 'auto' }).format(trip.days!, 'day'),
    ];
  };
  return (
    <div className="ta-page th-home">
      <Brand>
        <div className="th-corner">
          <AssistantButton />
          <AccountAvatar
            label={text.settings}
            href="/settings"
            onClick={() => void navigate({ to: '/settings' })}
          />
        </div>
      </Brand>
      <main>
        <header className="th-hero">
          <div data-page>
            <p>
              {now.toLocaleDateString(language, { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
            <h1 className="t-display">{text.greetings[greeting](user.name)}</h1>
          </div>
          <LivingPicture first={scene} className="th-hero-scene" />
          <ServerNotice status={status} />
          <Ground light="var(--th-door)" />
        </header>
        <section aria-label={text.apps} className="th-apps" data-page>
          {!apps && <span data-soon hidden />}
          {apps?.map((app) => (
            <a key={app.path} href={`/${app.path}/`}>
              <Card>
                <img src={`/${app.path}/icon.svg`} alt="" width="72" height="72" />
                <h2 className="t-heading">{app.names?.[language] ?? app.name}</h2>
                <Glance waits={inventory === undefined} now={standing(app.path)}>
                  {app.about?.[language] ?? app.about?.en}
                </Glance>
                <Icon name="down" />
              </Card>
            </a>
          ))}
          {apps?.length === 0 && (
            <div className="th-empty">
              <h2 className="t-heading">{text.noApps}</h2>
              <p>{text.noAppsHint}</p>
            </div>
          )}
          {apps && (
            <Link to="/data">
              <Card>
                <span className="th-data-icon">
                  <img src={house} alt="" width="36" height="48" />
                </span>
                <h2 className="t-heading">{data.entrance}</h2>
                <Glance
                  waits={inventory === undefined}
                  now={kept ? [kept, data.entranceHint] : undefined}
                >
                  {data.entranceHint}
                </Glance>
                <Icon name="down" />
              </Card>
            </Link>
          )}
        </section>
      </main>
      <section className="th-tools" aria-label={text.tools} data-page>
        <Tool
          title={phone}
          hint={text.phoneHint}
          action={text.showCode}
          onOpen={() => setSheet('phone')}
        />
        {assistants && (
          <Tool
            title={text.assistant}
            hint={text.assistantHint}
            action={text.showAddress}
            onOpen={() => setSheet('assistant')}
          />
        )}
        {isAdmin && <ServerLine status={status} problems={problems} />}
      </section>
      <Footer />
      <Sheet
        open={sheet === 'phone'}
        onOpenChange={(open) => setSheet(open ? 'phone' : null)}
        title={onlyHere() || onPhone() ? phone : text.scan}
      >
        {sheet === 'phone' && <PhoneCode />}
      </Sheet>
      <Sheet
        open={sheet === 'assistant'}
        onOpenChange={(open) => setSheet(open ? 'assistant' : null)}
        title={text.assistant}
      >
        <div className="th-steps">
          <p>{text.assistantSteps}</p>
          <DemoOnlyHere />
          <code>{`${location.origin}/mcp`}</code>
          <AsyncButton
            variant="primary"
            action={() => navigator.clipboard.writeText(`${location.origin}/mcp`)}
            busy={text.copy}
            done={text.copied}
          >
            {text.copy}
          </AsyncButton>
        </div>
      </Sheet>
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
  now: string[] | undefined;
  children: ReactNode;
}) =>
  now ? (
    <p>
      <strong>{now[0]}</strong> {now[1]}
    </p>
  ) : (
    <p data-waits={waits ? '' : undefined}>{children}</p>
  );

const Tool = ({
  title,
  hint,
  action,
  onOpen,
}: {
  title: string;
  hint: string;
  action: string;
  onOpen: () => void;
}) => (
  <div>
    <div>
      <h2 className="t-heading">{title}</h2>
      <p>{hint}</p>
    </div>
    <Button onClick={onOpen}>{action}</Button>
  </div>
);
