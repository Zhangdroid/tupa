import { useNavigate } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { OrderSheet } from '@tupa/app-web/form/order';
import { HomePage } from '@tupa/app-web/home';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { Living } from '@tupa/app-web/moment';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { SceneSlot } from '@tupa/app-web/scene';
import { SettingsSheet } from '@tupa/app-web/settings';
import { Button, Icon, SearchField, toast } from '@tupa/controls';
import { useReducer, useState, type ReactNode } from 'react';
import { addTasks, canMove, canOrder, moveTo, orderLines, tomorrow } from '../core/actions';
import { briefOf, suggest } from '../core/brief';
import { findLines, isNear, type Group, type Line, type Trip } from '../core/model';
import { useBoard } from './board';
import { SettleProvider, useGlide } from './glide';
import { House } from './house';
import { Finished, Lines } from './line';
import { TaskForm } from './task-form';
import { useWords } from './words';

/** Fewer than this are seen at one glance, so nobody has to search. */
const many = 10;

export function Home({ query }: { query: string }) {
  const navigate = useNavigate();
  const t = useTranslations();
  const show = useSheets();
  const { board, day } = useBoard();
  const words = useWords(day);
  const root = useGlide();
  const [, settle] = useReducer((times: number) => times + 1, 0);
  const { sync } = useSnapshot();
  // Before the first answer of the server nobody knows whether there is nothing.
  const [isKnown, setKnown] = useState(sync !== 'syncing');
  if (!isKnown && sync !== 'syncing') setKnown(true);
  const { today, done, ahead, trips, notes, any, before } = board;
  const hasLines = board.lines.length > 0 || trips.length > 0;
  const near = trips.filter(({ of }) => isNear(of, day));
  const later = trips.filter(({ of }) => !isNear(of, day));
  const days = ahead.length > 0 && (
    <div className="d-days">
      {ahead.map(({ of, lines }) => (
        <section key={of} data-group={of}>
          <h2>{words.day(of)}</h2>
          <Lines lines={lines} />
        </section>
      ))}
    </div>
  );
  const places = [
    ...later.map((group) => <TripGroup key={group.of.id} group={group} />),
    ...notes.map(({ of, lines }) => (
      <section key={of.id} data-group={of.id}>
        <Title icon="notebook" href={`/note/${of.id}`}>
          {of.title}
        </Title>
        <Lines lines={lines} inTrip />
      </section>
    )),
  ];
  const anyTime = (any.length > 0 || before.length > 0) && (
    <section className="d-any" data-group="any">
      {any.length > 0 && (
        <>
          <h2 className="t-heading">{t('home.any')}</h2>
          <Lines lines={any} />
          <OrderButton lines={any} />
        </>
      )}
      <Finished lines={before} label={t('home.before', { count: before.length })} />
    </section>
  );
  // Both halves of a wide window have something to say.
  const isBeside = !days && !places.length;

  return (
    <HomePage
      title={hasLines ? t('home.title') : undefined}
      door={!hasLines && isKnown}
      onSettings={() => show((sheet) => <SettingsSheet {...sheet} />)}
    >
      <SettleProvider value={settle}>
        {hasLines ? (
          <div className="d-home" ref={root}>
            <header>
              <Greeting />
              <House before={done} lines={today} />
            </header>
            {(query || board.lines.length >= many) && (
              <SearchField
                label={t('home.search')}
                clearLabel={t('home.clear')}
                value={query}
                onValueChange={(q) =>
                  void navigate({
                    ...{ to: '/', search: { q: q || undefined } },
                    ...{ replace: true, resetScroll: false, viewTransition: false },
                  })
                }
              />
            )}
            {query.trim() ? (
              <Found query={query} />
            ) : (
              <div className="d-columns">
                <div>
                  <section data-group="today">
                    <h2 className="t-heading">{t('common.today')}</h2>
                    {today.length > 0 && <Lines lines={today} whole />}
                    <div className="d-act">
                      <Rest lines={today.filter(canMove)} />
                      <OrderButton lines={today} />
                    </div>
                    <Finished lines={done} label={t('home.done', { count: done.length })} />
                  </section>
                  {near.map((group) => (
                    <TripGroup key={group.of.id} group={group} />
                  ))}
                  {!isBeside && anyTime}
                </div>
                <div>
                  {days}
                  {places}
                  {isBeside && anyTime}
                </div>
              </div>
            )}
          </div>
        ) : !isKnown ? (
          // Only a slow server shows it.
          <div className="none d-wait" aria-busy="true">
            <SceneSlot scene="arch" />
          </div>
        ) : (
          <div className="none">
            <SceneSlot scene="arch" />
            <div data-quiet>
              <h1 className="t-title">{t('home.empty')}</h1>
              <p>{t('home.emptyBody')}</p>
              <Button variant="primary" onClick={() => show((sheet) => <TaskForm {...sheet} />)}>
                {t('nav.item')}
              </Button>
            </div>
          </div>
        )}
      </SettleProvider>
    </HomePage>
  );
}

/** Everything with these words, wherever it stands. What is done comes last. */
function Found({ query }: { query: string }) {
  const t = useTranslations('home');
  const { board } = useBoard();
  const found = findLines(board.lines, query);
  return (
    <section className="d-found" data-group="found" aria-label={t('search')}>
      {found.length ? <Lines lines={found.slice(0, 200)} whole /> : <p>{t('nothing')}</p>}
    </section>
  );
}

/** One or two lines have no order that matters. */
function OrderButton({ lines }: { lines: readonly Line[] }) {
  const t = useTranslations('order');
  const store = useRecords();
  const show = useSheets();
  const own = lines.filter(canOrder);
  if (own.length < 3) return null;
  return (
    <Button
      variant="ghost"
      className="d-rest"
      onClick={() =>
        show((sheet) => (
          <OrderSheet
            {...sheet}
            items={own.map(({ key, title }) => ({ id: key, title }))}
            onSave={(keys) => orderLines(store, own, keys)}
          />
        ))
      }
    >
      {t('change')}
    </Button>
  );
}

/** How the day stands, and what comes next. */
function Greeting() {
  const t = useTranslations('brief');
  const locale = useLocale();
  const { board, clock, day, moved } = useBoard();
  const brief = briefOf(board, { day, clock }, moved);
  const leaving = board.trips.find(({ of }) => of.from === tomorrow(day))?.of;
  const b = (text: ReactNode) => <b>{text}</b>;
  const more = leaving
    ? t.rich('leaving', { b, trip: leaving.title })
    : brief.say === 'open' && brief.late > 0 && t.rich('late', { b, count: brief.late });
  return (
    <p className="t-title d-greeting" aria-live="polite">
      <span>
        {brief.say === 'open' && t.rich('open', { b, count: brief.count })}
        {brief.say === 'allDone' && (
          <>
            {t.rich('allDone', { b, count: brief.count })} <Living emoji="✨" move="glint" />
          </>
        )}
        {brief.say === 'moved' && t.rich('moved', { b })}
        {brief.say === 'free' && t.rich('free', { b })}
      </span>
      {/* A sentence begins on a line of its own before it breaks. Chinese has room behind its point. */}
      {!/^(zh|ja)/.test(locale) && ' '}
      {more && <span>{more}</span>}
    </p>
  );
}

function Title({
  icon,
  href,
  note,
  children,
}: {
  icon: 'suitcase' | 'notebook';
  href: string;
  note?: string | undefined;
  children: string;
}) {
  const { linked } = useBoard();
  const inner = (
    <>
      <Icon name={icon} />
      <span>{children}</span>
      {linked && <Icon name="right" />}
    </>
  );
  return (
    <div className="d-place">
      <h2 className="t-heading">{linked ? <a href={href}>{inner}</a> : inner}</h2>
      {note && <small>{note}</small>}
    </div>
  );
}

/** What is left for a trip and has no day, with what people forget before one. */
function TripGroup({ group: { of: trip, lines } }: { group: Group<Trip> }) {
  const t = useTranslations('usual');
  const store = useRecords();
  const region = useRegion();
  const { board, day } = useBoard();
  const words = useWords(day);
  const home = new Intl.Locale(region).maximize().region;
  const some = suggest(board, trip, day, home, (name) => t(name));
  return (
    <section data-group={trip.id}>
      <Title icon="suitcase" href={`/trip/${trip.id}`} note={words.phase(trip)}>
        {trip.title}
      </Title>
      {lines.length > 0 && <Lines lines={lines} inTrip />}
      {some.length > 0 && (
        <div className="d-usual" role="group" aria-label={t('label')}>
          {some.map(({ title, lead }) => (
            <button
              key={title}
              type="button"
              className="d-suggestion"
              data-glide={title}
              onClick={() => void addTasks(store, [{ title, lead, trip }])}
            >
              <Icon name="plus" />
              <span>{title}</span>
              <small>{words.lead(lead)}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** Not today: one press moves what is left, and undo brings it back. */
function Rest({ lines }: { lines: readonly Line[] }) {
  const t = useTranslations('home');
  const store = useRecords();
  const { day, setMoved } = useBoard();
  if (!lines.length) return null;
  const move = async () => {
    const undo = await moveTo(store, lines, tomorrow(day));
    setMoved(true);
    toast(t('moved', { count: lines.length }), {
      onUndo: () => {
        void undo().then(() => setMoved(false));
      },
    });
  };
  return (
    <Button className="d-rest" onClick={() => void move()}>
      {t('rest', { count: lines.length })}
    </Button>
  );
}
