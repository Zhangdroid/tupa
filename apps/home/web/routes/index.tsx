import { Loading, LoadFailure } from '@tupa/app-web/feedback';
import { useReadStatus } from '@tupa/app-web/read-status';
import { appOf, readApps, type InstalledApp } from '@tupa/app-web/apps';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { AccountAvatar, Brand, SignInScreen, useAccount, useRegion } from '@tupa/account/react';
import { AssistantButton } from '@tupa/assistant';
import { calm, Card, Icon, PageSwitch, Spring, wake } from '@tupa/controls';
import type { SceneName } from '@tupa/scenes';
import house from '@tupa/scenes/views/arch.svg';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { thingsIn } from '../core/data/kinds';
import { useWords } from '../core/data/words';
import { Footer } from '../ui/frame';
import { tripAhead, useInventory } from '../core/glance';
import { useStandings, wordsFor } from '../core/app-summaries';
import { useMessages } from '../core/messages';
import { LivingPicture, Picture } from '../ui/picture';
import { useLanguage } from '../core/preferences';
import { ServerLine, ServerNotice, useServerStatus } from '../ui/server/status';
import { useServer } from '../core/setup-state';
import {
  AssistantSheet,
  DeviceSheet,
  onPhone,
  useAssistantNames,
  useAssistants,
} from '../ui/sheets';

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
  const { failed, retry, retrying, settle, turn } = useReadStatus('catalog');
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
    let current = true;
    readApps().then(
      (installed) => {
        if (!current) return;
        setApps((lastApps = installed));
        settle(false);
      },
      () => current && settle(true),
    );
    return () => {
      current = false;
    };
  }, [settle, turn]);
  const zones = inventory?.zones ?? [];
  /** The apps that have something of this person. The others can say at once what they are for. */
  const used = new Set(
    zones.flatMap(({ types }) => types.map(({ type }) => appOf({ type, id: '' }).path)),
  );
  const cards = inventory === undefined && !isLate ? null : apps;
  const grid = useCardEntrance(Boolean(cards));
  // A small installation has room for data beside the apps. In a full library it belongs with access.
  const separateData = (cards?.length ?? 0) >= 3 || (!apps && failed);
  const things = zones.reduce((sum, zone) => sum + thingsIn(zone), 0);
  const bytes = zones.reduce((sum, zone) => sum + zone.bytes, 0);
  const standings = useStandings(user, inventory, apps, region);
  const kept = things > 0 && data.kept(things);
  // The translation controls word order and any suffix after the name.
  const [before = '', after] = text.greetings[greeting]('\uFFFC').split('\uFFFC');
  /** What matters in an app right now, for the apps that have such a thing. */
  const trip = tripAhead(zones);
  const standing = (path: string) => {
    if (path === 'trip' && trip)
      return [
        trip.title,
        trip.day
          ? data.tripDay(trip.day, trip.of!)
          : new Intl.RelativeTimeFormat(region, { numeric: 'auto' }).format(trip.days!, 'day'),
      ];
    const known = standings?.[path];
    return known && wordsFor(known, { text: text.standing, words, language, region });
  };
  const progress = (path: string) => {
    if (path === 'trip' && trip?.day && trip.of) return trip.day / trip.of;
    const value = standings?.[path];
    if (value?.say === 'reading') return value.share;
    if (value?.say === 'habits' && value.done !== undefined && value.of)
      return value.done / value.of;
    return undefined;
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
        <section ref={grid} aria-label={text.apps} className="th-apps" data-page>
          {!cards &&
            (!apps && failed ? (
              <LoadFailure
                title={data.catalogFailed}
                action={data.retry}
                retry={retry}
                busy={retrying}
                loading={data.loading}
              />
            ) : (
              <div data-soon>
                <Loading message={data.loading} />
              </div>
            ))}
          {cards?.map((app) => (
            <a key={app.path} href={`/${app.path}/`} data-fades="">
              <Card>
                <span className="th-arch">
                  <img src={`/${app.path}/icon.svg`} alt="" width="100" height="100" />
                </span>
                <h2 className="t-heading">{app.names?.[language] ?? app.name}</h2>
                <Glance
                  waits={
                    inventory === undefined ||
                    (used.has(app.path) && !standings && app.path !== 'trip')
                  }
                  progress={progress(app.path)}
                  now={standing(app.path)}
                >
                  {app.about?.[language] ?? app.about?.en}
                </Glance>
                <Icon name="right" />
              </Card>
            </a>
          ))}
          {cards?.length === 0 && (
            <div className="th-empty">
              <h2 className="t-heading">{text.noApps}</h2>
              <p>{text.noAppsHint}</p>
            </div>
          )}
          {cards && !separateData && (
            <Link to="/data" data-fades="">
              <Card>
                <img className="th-arch" src={house} alt="" width="50" height="66" />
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
                <Icon name="right" />
              </Card>
            </Link>
          )}
        </section>
        {separateData && (
          <Link to="/data" className="th-library">
            <span className="th-data-icon">
              <img src={house} alt="" width="17" height="23" />
            </span>
            <span className="th-library-name">{data.entrance}</span>
            {kept && <span className="th-library-count">{kept}</span>}
            <span className="th-library-action">
              {text.storageAccess(bytes > 0 ? words.bytes(bytes) : undefined)}
            </span>
            <Icon name="right" />
          </Link>
        )}
      </div>
      {/* They stand below the apps, so they wait for them and are not pushed down. */}
      {(cards || failed) && (
        <section className="th-tools" data-fades="" aria-label={text.tools} data-page>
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
      {cards && <Footer />}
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

/** Use both springs for timing, keeping the card and its contents at their final size. */
function cardMotion() {
  const lead = new Spring(1, 'lead');
  const trail = new Spring(1, 'trail');
  lead.target = trail.target = 0;
  return Array.from({ length: 37 }, (_, index) => {
    if (index) {
      lead.step(1 / 60);
      trail.step(1 / 60);
    }
    return { top: index === 36 ? 0 : lead.x, base: index === 36 ? 0 : Math.max(0, trail.x) };
  });
}

/** The first visible row leads. A short wave follows the grid, even when it has one column. */
function useCardEntrance(ready: boolean) {
  const grid = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const root = grid.current;
    if (
      !ready ||
      !root ||
      calm() ||
      document.documentElement.matches('[data-travelled], [data-crossing], [data-arriving]')
    )
      return;
    const cards = Array.from(root.querySelectorAll<HTMLElement>(':scope > a'), (link) => ({
      link,
      box: link.getBoundingClientRect(),
    })).filter(({ box }) => box.top < innerHeight && box.bottom > 0);
    const origin = cards[0]?.box;
    if (!origin) return;
    const motion = cardMotion();
    const animations = cards.map(({ link, box }) => {
      const column = (box.left - origin.left) / box.width;
      const row = (box.top - origin.top) / box.height;
      const distance = Math.hypot(column * 0.76, row);
      const delay = 312 * (1 - Math.exp(-0.43 * distance)) + 12 * column;
      link.dataset.arrive = '';
      link.style.setProperty('--th-follow', `${Math.round(delay * 0.46)}ms`);
      const rise = 18 + Math.min(14, distance * 5);
      const frames = motion.map(({ top, base }) => {
        const y = (top * 0.32 + base * 0.68) * rise;
        return { opacity: 1 - base, transform: `translate3d(0, ${y}px, 0)` };
      });
      return link.animate(frames, {
        duration: 555 + Math.min(90, distance * 36),
        delay,
        fill: 'backwards',
      });
    });
    const below = root.closest('.th-home')?.querySelectorAll('.th-library, .th-tools') ?? [];
    for (const row of below) {
      if (row.getBoundingClientRect().top >= innerHeight) continue;
      animations.push(
        row.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 340,
          delay: Math.min(300, 95 + cards.length * 24),
          easing: 'ease-out',
          fill: 'backwards',
        }),
      );
    }
    wake();
    const stop = () => animations.forEach((animation) => animation.cancel());
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    reduced.addEventListener('change', stop);
    const home = root.closest('.th-home');
    home?.addEventListener('focusin', stop);
    return () => {
      reduced.removeEventListener('change', stop);
      home?.removeEventListener('focusin', stop);
      cards.forEach(({ link }) => {
        delete link.dataset.arrive;
        link.style.removeProperty('--th-follow');
      });
      stop();
    };
  }, [ready]);
  return grid;
}

/** How things stand in an app, or what it is for while there is nothing to tell. */
const Glance = ({
  waits,
  now,
  progress,
  children,
}: {
  waits: boolean;
  now: readonly (string | undefined)[] | undefined;
  progress?: number | undefined;
  children: ReactNode;
}) =>
  now ? (
    <p key="value">
      <strong title={now[1] ? now[0] : undefined} data-may-cut={now[1] ? '' : undefined}>
        {now[0]}
      </strong>{' '}
      <span className="th-fact">
        {now[1] && <span>{now[1]}</span>}
        {progress !== undefined && now[1] && (
          <span className="th-meter" aria-hidden="true">
            <span>
              <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, progress))})` }} />
            </span>
          </span>
        )}
      </span>
    </p>
  ) : waits ? (
    // The room of two lines, so that no card changes its height when they arrive.
    <p key="waiting" data-waits aria-hidden="true">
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
    <Icon name="right" />
  </button>
);
