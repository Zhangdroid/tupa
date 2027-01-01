import { getRouteApi, useNavigate, useRouter } from '@tanstack/react-router';
import { useOpenRecord } from '@tupa/assistant';
import { Button, Card, enterPart, Grow, Icon, leavePart, toast } from '@tupa/controls';
import { backToApp, stepBack } from '@tupa/app-web/app/back';
import { useTranslations } from '@tupa/app-web/i18n';
import { Faces, SyncNote } from '@tupa/app-web/parts';
import { PhotoCredit, usePhotoPage } from '@tupa/app-web/photo';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { sceneOf, SceneSlot } from '@tupa/app-web/scene';
import {
  Activity,
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useFormats } from '../app/format';
import { useTripPhoto } from '../app/photo';
import { useTrip } from '../app/trips';
import { faceOf } from '../core/model';
import { useForms } from '../forms/sheets';
import { Ideas } from '../ideas/ideas';
import { List } from '../list/list';
import { Money } from '../money/money';
import { toCalendar } from '../core/calendar';
import { useKeptPapers } from '../forms/papers';
import { MapPage, TripMap } from '../plan/map';
import { Destinations } from '../plan/sight';
import { Stream } from '../plan/stream';
import { Greeting, UsualNote } from './greeting';
import { Head } from './head';
import { NextCard } from './next-card';
import { Opening } from './opening';
import { Tiles } from './tiles';
import type { TripViewName } from '../app/dock';

const route = getRouteApi('/$tripId');

/** The layout with two columns, as in styles.css. */
const columns = typeof matchMedia === 'undefined' ? undefined : matchMedia('(min-width: 960px)');
const useColumns = () =>
  useSyncExternalStore(
    (changed) => {
      columns?.addEventListener('change', changed);
      return () => columns?.removeEventListener('change', changed);
    },
    () => columns?.matches ?? false,
    () => false,
  );

const asked = new Set<string>();

export function Trip() {
  const t = useTranslations();
  const formats = useFormats();
  const open = useForms();
  const { tripId } = route.useParams();
  const { view: page, day } = route.useSearch();
  /** The map lies over the plan, which stays as it is. */
  const view = page === 'map' ? 'plan' : page;
  const navigate = useNavigate();
  const router = useRouter();
  const trip = useTrip(tripId);
  const { ready, sync } = useSnapshot();

  useOpenRecord(trip && { type: 'tupa.trip', id: trip.record.id, title: trip.title });

  // Whoever is looking at the trip of someone else when it goes away learns why the page is gone.
  const theirs = useRef<string>(undefined);
  useEffect(() => {
    if (trip) theirs.current = trip.owner && trip.title;
    else if (theirs.current) {
      toast(t('trip.gone', { title: theirs.current }));
      void navigate({ to: '/', replace: true });
    }
  }, [trip, t, navigate]);

  // Someone who has just joined is asked once who they are.
  const lost = !!trip && !trip.me && !trip.readOnly && !asked.has(tripId);
  // A trip that came from elsewhere may have nobody in it yet. Its owner needs no question then.
  const alone = lost && !trip.owner && trip.people.length === 0;
  const asks = lost && !alone;
  useEffect(() => {
    if (!asks) return;
    asked.add(tripId);
    open({ kind: 'who', tripId });
  }, [asks, open, tripId]);
  const store = useRecords();
  const zoneId = trip?.zoneId;
  // Before everything has arrived, an empty trip may only be a trip that is still on its way.
  const adds = useSnapshot().sync === 'synced' && alone && zoneId;
  useEffect(() => {
    if (!adds) return;
    asked.add(tripId);
    const payload = { name: t('form.me') };
    store
      .write(adds, [{ kind: 'create', type: 'tupa.participant', payload }])
      .catch(() => asked.delete(tripId));
  }, [adds, store, t, tripId]);

  const photo = useTripPhoto(trip?.record);
  const onPhoto = usePhotoPage(photo);

  // In two columns only the right one changes. The trip itself stays on the left.
  const beside = useColumns();
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(view);
  /**
   * What is not the same on two pages of the trip. Cards fade by themselves, because glass inside
   * something that fades loses the photo behind it.
   */
  const changing = () =>
    box.current!.querySelectorAll<HTMLElement>(
      [
        '.trip-body .t-card',
        '.trip-page',
        '.trip-foot',
        ...(beside ? [] : ['.trip-title', '.tile']),
      ].join(),
    );
  useLayoutEffect(() => {
    const from = before.current;
    if (from === view || !box.current) return;
    before.current = view;
    const direction = view === 'plan' ? 'back' : from === 'plan' ? 'forward' : 'none';
    enterPart(changing(), direction);
    // What was pressed is gone, so whoever uses the keyboard goes on from the name of the page.
    if (document.activeElement === document.body)
      box.current.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true });
    // Only another page is a reason, not another width.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const wanted = useRef(view);
  const turn = async (to: TripViewName) => {
    wanted.current = to;
    if (to === view) return;
    await leavePart(changing());
    if (wanted.current === to) {
      const page = new RegExp(`/${tripId}\\?.*view=${to}\\b`);
      if (to !== 'plan' || !stepBack(router, (href) => page.test(href)))
        await navigate({ to: '/$tripId', params: { tripId }, search: { view: to } });
    }
    // Someone was faster and has chosen the page they were on, so it comes back.
    else if (wanted.current === view) enterPart(changing());
  };

  useEffect(() => {
    if (trip) document.title = trip.title;
    return () => {
      document.title = 'Trip';
    };
  }, [trip]);

  useKeptPapers(trip);

  // On a new device it only arrives with the first sync.
  if (!trip && (!ready || sync === 'syncing')) return <Opening />;
  if (!trip)
    return (
      <div className="lost" data-page>
        <SceneSlot scene="arch" className="lost-scene" />
        <h1 className="t-title">{t('trip.notFound')}</h1>
        <p>{t('trip.notFoundBody')}</p>
        <Button variant="primary" onClick={() => void navigate({ to: '/' })}>
          {t('trip.back')}
        </Button>
      </div>
    );

  const plan = view === 'plan';
  /** Whether the trip itself is in sight. Beside another page it stays. */
  const main = plan || beside;
  const back = () => {
    if (backToApp(router)) return;
    if (!main) return void turn('plan');
    if (!stepBack(router, (href) => new URL(href, location.origin).pathname === '/'))
      void navigate({ to: '/' });
  };
  /** A phone and a Mac open the file in the calendar itself. */
  const toOwnCalendar = () => {
    const words = {
      number: t('form.number'),
      confirmation: t('form.confirmation'),
      seat: t('form.seat'),
      room: t('form.room'),
    };
    const file = new Blob([toCalendar(trip, words)], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `${trip.title.replace(/[\\/:*?"<>|]/g, '-')}.ics`;
    link.click();
    toast(t('trip.calendarFile'));
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  const people = trip.people.map(faceOf);
  /** Whom to thank, at the very end. */
  const foot = (
    <footer className="trip-foot">
      <SyncNote />
      {plan && <UsualNote trip={trip} />}
      {onPhoto && photo && <PhotoCredit photo={photo} />}
    </footer>
  );
  const title = main ? trip.title : t(`trip.${view}`);
  return (
    <Destinations value={trip.destinations}>
      <div
        className="trip"
        ref={box}
        data-photo={onPhoto || undefined}
        data-inner={!plan || undefined}
        data-undated={trip.phase.kind === 'undated' || undefined}
        data-now={trip.phase.kind === 'now' || undefined}
      >
        <Bar title={title} back={t(main ? 'trip.back' : 'trip.backToPlan')} onBack={back}>
          <button
            type="button"
            className="round"
            aria-label={t('find.title')}
            onClick={() => open({ kind: 'find', tripId: trip.record.id })}
          >
            <Icon name="search" />
          </button>
          {!trip.readOnly && (
            <button
              type="button"
              className="round"
              aria-label={t('trip.edit')}
              onClick={() => open({ kind: 'trip', trip })}
            >
              <Icon name="edit" />
            </button>
          )}
          <button
            type="button"
            className="trip-people"
            aria-label={t('form.people')}
            onClick={() => open({ kind: 'people', tripId: trip.record.id })}
          >
            {people.length > 1 ? (
              // The name of the trip needs room beside them.
              <Faces people={people} label={t('trip.people', { count: people.length })} most={3} />
            ) : (
              <span className="round">
                <Icon name="person-add" />
              </span>
            )}
          </button>
        </Bar>
        <header className="trip-head" data-still>
          {main && !onPhoto && (
            <SceneSlot scene={sceneOf(trip.record.payload.scene)} className="trip-scene" />
          )}
          <div
            className="trip-title"
            key={beside ? 'trip' : view}
            data-quiet
            data-page={onPhoto ? undefined : true}
          >
            <Head
              photo={onPhoto ? photo : undefined}
              title={
                <>
                  <p className="trip-facts">
                    {main
                      ? [
                          // The words below count the days until a trip.
                          trip.phase.kind !== 'upcoming' && formats.phase(trip.phase),
                          ...formats.facts(trip, false),
                          trip.owner && t('trip.by', { name: trip.owner }),
                        ]
                          .filter(Boolean)
                          // A line ends after a dot, never in the middle of a date.
                          .map((fact, index, { length }) => (
                            <Fragment key={index}>
                              <span>{index < length - 1 ? `${fact}\u00a0·` : fact}</span>{' '}
                            </Fragment>
                          ))
                      : trip.title}
                  </p>
                  <h1 className="t-title" tabIndex={-1}>
                    {title}
                  </h1>
                </>
              }
            >
              {main && (
                <Grow>
                  <Greeting trip={trip} onOpen={(view) => open({ kind: 'view', trip, view })} />
                </Grow>
              )}
            </Head>
          </div>
          {main && <Tiles trip={trip} view={view} onOpen={(to) => void turn(to)} />}
        </header>
        {/* The days are the largest part of a trip. They only hide, so coming back is quick. */}
        <Activity mode={plan ? 'visible' : 'hidden'}>
          <div className="trip-body" data-page={onPhoto ? undefined : true}>
            <Grow>
              <div className="trip-top">
                <NextCard trip={trip} onTurn={(to) => void turn(to)} />
                {/* During the trip, today comes first. */}
                {trip.phase.kind !== 'now' && <TripMap trip={trip} />}
              </div>
            </Grow>
            <Stream trip={trip} asked={day}>
              {trip.phase.kind === 'now' && <TripMap trip={trip} />}
            </Stream>
            {trip.phase.kind !== 'past' && trip.days.some(({ stops }) => stops.length) && (
              <Button variant="ghost" className="to-calendar" onClick={toOwnCalendar}>
                <Icon name="calendar" />
                {t('trip.toCalendar')}
              </Button>
            )}
            {foot}
          </div>
        </Activity>
        {!plan && (
          <div className="trip-body" key={view} data-page={onPhoto ? undefined : true}>
            {beside && (
              <header className="trip-page" data-theme={onPhoto ? 'dark' : undefined}>
                <button
                  type="button"
                  className="round"
                  aria-label={t('trip.backToPlan')}
                  onClick={() => void turn('plan')}
                >
                  <Icon name="left" />
                </button>
                <h2>{t(`trip.${view}`)}</h2>
              </header>
            )}
            {view === 'ideas' && (
              <Ideas
                trip={trip}
                onOpen={(idea) => open({ kind: 'stop', trip, idea })}
                onAdd={() => open({ kind: 'stop', trip })}
              />
            )}
            {view === 'money' && (
              <Money
                trip={trip}
                onOpen={(purchase) => open({ kind: 'expense', trip, purchase })}
                onAdd={() => open({ kind: 'expense', trip })}
                onSettleIn={() => open({ kind: 'settle', tripId })}
                onDebt={(debt) => open({ kind: 'debt', tripId, debt })}
              />
            )}
            {view === 'list' && (
              <Card>
                <List trip={trip} />
              </Card>
            )}
            {foot}
          </div>
        )}
        {page === 'map' && <MapPage trip={trip} day={day} />}
      </div>
    </Destinations>
  );
}

/** Stays at the top. The title moves into it once the large one has scrolled away. */
function Bar({
  title,
  back,
  onBack,
  children,
}: {
  title: string;
  back: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  /** In two columns the title stays, and only what lies on the right goes below the top. */
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    const read = () => {
      const heading = document.querySelector('.trip-title h1')?.getBoundingClientRect();
      setScrolled(Boolean(heading && heading.bottom < bar.current!.offsetHeight));
      setMoved(scrollY > 4);
    };
    read();
    addEventListener('scroll', read, { passive: true });
    return () => removeEventListener('scroll', read);
  }, [title]);
  return (
    <div
      className="trip-bar"
      ref={bar}
      data-scrolled={scrolled || undefined}
      data-moved={moved || undefined}
    >
      <button type="button" className="round" aria-label={back} onClick={onBack}>
        <Icon name="left" />
      </button>
      <b aria-hidden="true">
        <span>{title}</span>
      </b>
      {children}
    </div>
  );
}
