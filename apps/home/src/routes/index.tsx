import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { isDemo } from '@tupa/account/demo';
import { AccountAvatar, Brand, SignInScreen, useAccount } from '@tupa/account/react';
import { AssistantButton } from '@tupa/assistant';
import { AsyncButton, Button, Card, Ground, Icon, Niche, PageSwitch, Sheet } from '@tupa/controls';
import type { SceneName } from '@tupa/scenes';
import { useEffect, useState } from 'react';
import { useDataMessages } from '../data/messages';
import { Footer } from '../frame';
import { useMessages } from '../messages';
import { PairingCode } from '../pairing';
import { Picture } from '../picture';
import { useLanguage } from '../preferences';
import { ServerLine, ServerNotice, ServerSheet, useServerStatus } from '../server/status';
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
      {state.status === 'signed-in' && <Apps name={state.user.name} />}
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
    if (isDemo) return;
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

const Apps = ({ name }: { name: string }) => {
  const text = useMessages();
  const language = useLanguage();
  const data = useDataMessages();
  const navigate = useNavigate();
  const [apps, setApps] = useState(lastApps);
  const [sheet, setSheet] = useState<'phone' | 'assistant' | 'server' | null>(null);
  const { isAdmin, status } = useServerStatus();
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
            <h1 className="t-display">{text.greetings[greeting](name)}</h1>
          </div>
          <div className="th-hero-scene" aria-hidden="true">
            <Picture scene={scene} />
          </div>
          <ServerNotice status={status} onOpen={() => setSheet('server')} />
          <Ground light="var(--th-door)" />
        </header>
        <section aria-label={text.apps} className="th-apps" data-page>
          {apps?.map((app) => (
            <a key={app.path} href={`/${app.path}/`}>
              <Card>
                <img src={`/${app.path}/icon.svg`} alt="" width="72" height="72" />
                <h2 className="t-heading">{app.names?.[language] ?? app.name}</h2>
                <p>{app.about?.[language] ?? app.about?.en}</p>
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
          {/* The demo has no server that could answer. */}
          {apps && !isDemo && (
            <Link to="/data">
              <Card>
                <Niche icon="arch" lit className="th-data-door" />
                <h2 className="t-heading">{data.entrance}</h2>
                <p>{data.entranceHint}</p>
                <Icon name="down" />
              </Card>
            </Link>
          )}
        </section>
      </main>
      <section className="th-tools" aria-label={text.tools} data-page>
        {isDemo ? (
          <Tool
            title={text.demoTitle}
            hint={text.demoHint}
            action={text.demoOwn}
            onOpen={() => location.assign('https://tupa.one')}
          />
        ) : (
          <Tool
            title={text.phone}
            hint={text.phoneHint}
            action={text.showCode}
            onOpen={() => setSheet('phone')}
          />
        )}
        {assistants && (
          <Tool
            title={text.assistant}
            hint={text.assistantHint}
            action={text.showAddress}
            onOpen={() => setSheet('assistant')}
          />
        )}
        {isAdmin && !isDemo && <ServerLine status={status} onOpen={() => setSheet('server')} />}
      </section>
      <Footer />
      <Sheet
        open={sheet === 'phone'}
        onOpenChange={(open) => setSheet(open ? 'phone' : null)}
        title={text.scan}
      >
        <p className="th-hint">{text.scanHint}</p>
        {sheet === 'phone' && <PairingCode />}
      </Sheet>
      <ServerSheet open={sheet === 'server'} onClose={() => setSheet(null)} status={status} />
      <Sheet
        open={sheet === 'assistant'}
        onOpenChange={(open) => setSheet(open ? 'assistant' : null)}
        title={text.assistant}
      >
        <div className="th-steps">
          <p>{text.assistantSteps}</p>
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
