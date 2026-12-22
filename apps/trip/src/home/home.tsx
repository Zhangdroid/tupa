import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { Button, Card, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { SyncNote, useArrival } from '@tupa/app-web/parts';
import { photoAddress, usePhotoPage } from '@tupa/app-web/photo';
import { useSnapshot } from '@tupa/app-web/records';
import { sceneOf, SceneSlot, useSceneSwipe } from '@tupa/app-web/scene';
import { useMemo, useRef, useState } from 'react';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { kindOf, readTrip, readTrips, type TripSummary, type TripView } from '../core/model';
import { useForms } from '../forms/sheets';
import { Greeting } from '../trip/greeting';
import { Head } from '../trip/head';

const route = getRouteApi('/');

export function Home() {
  const t = useTranslations();
  const navigate = useNavigate();
  const open = useForms();
  const { records } = useSnapshot();
  const { at } = route.useSearch();
  const trips = useMemo(() => readTrips(records), [records]);
  const index = Math.max(
    0,
    trips.findIndex((trip) => trip.record.id === at),
  );
  const id = trips[index]?.record.id;
  const trip = useMemo(() => (id ? readTrip(records, id) : undefined), [records, id]);
  const show = (next: number) =>
    void navigate({
      to: '/',
      search: { at: trips[next]!.record.id },
      replace: true,
      resetScroll: false,
    });
  const scenes = useMemo(() => trips.map((one) => sceneOf(one.record.payload.scene)), [trips]);
  const swipe = useSceneSwipe(scenes, index, show);
  const swipePhoto = useSwipe((step) => trips[index + step] && show(index + step));
  const arrival = useArrival(id);
  const photo = trip?.record.payload.photo;
  const onPhoto = usePhotoPage(photo);

  if (!trip)
    return (
      <div className="home">
        <SceneSlot scene="arch" className="home-scene" />
        <div className="home-text" data-quiet data-page>
          <h1 className="t-display">{t('home.empty')}</h1>
          <p className="facts">{t('home.emptyBody')}</p>
          <Button variant="primary" onClick={() => open({ kind: 'trip' })}>
            {t('home.new')}
          </Button>
          <SyncNote />
        </div>
      </div>
    );

  const past = trips.filter((one) => one.phase.kind === 'past');
  const ahead = trips.filter((one) => one.phase.kind !== 'past');
  const row = (one: TripSummary) => (
    <Row
      key={one.record.id}
      trip={one}
      current={one.record.id === id}
      onShow={() => show(trips.indexOf(one))}
    />
  );
  return (
    <div className="home" data-photo={onPhoto || undefined} {...(onPhoto && swipePhoto)}>
      {!onPhoto && <SceneSlot scene={scenes[index]!} className="home-scene" {...swipe} />}
      <div className="home-text" data-quiet data-page>
        <Head
          key={id}
          photo={onPhoto ? photo : undefined}
          className={arrival}
          title={
            <Link to="/$tripId" params={{ tripId: trip.record.id }} search={{ view: 'plan' }}>
              <h1 className="t-display">{trip.title}</h1>
            </Link>
          }
        >
          <Greeting trip={trip} lines={2} />
        </Head>
      </div>
      <Card className="home-card" data-quiet data-page>
        {trip.phase.kind === 'now' && <Next trip={trip} />}
        <nav className="trips" aria-label={t('home.all')}>
          {(ahead.length ? ahead : past).map(row)}
          {ahead.length > 0 && past.length > 0 && (
            <details open={trip.phase.kind === 'past' || undefined}>
              <summary>
                {t('home.past')}
                <Icon name="down" />
              </summary>
              {past.map(row)}
            </details>
          )}
        </nav>
        <SyncNote />
      </Card>
    </div>
  );
}

/** One trip in the list, with its own small photo. */
function Row({
  trip,
  current,
  onShow,
}: {
  trip: TripSummary;
  current: boolean;
  onShow: () => void;
}) {
  const formats = useFormats();
  const { photo } = trip.record.payload;
  const [failed, setFailed] = useState(false);
  return (
    <Link
      to="/$tripId"
      params={{ tripId: trip.record.id }}
      search={{ view: 'plan' }}
      data-current={current || undefined}
      // A mouse browses: the picture changes to the trip under it.
      onPointerEnter={(event) => event.pointerType === 'mouse' && !current && onShow()}
      onFocus={(event) => event.currentTarget.matches(':focus-visible') && !current && onShow()}
    >
      <span className="thumb">
        {photo && !failed ? (
          <img
            src={photoAddress(photo, 200)}
            alt=""
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          <Icon name="suitcase" />
        )}
      </span>
      <span>
        <b>{trip.title}</b>
        <small>{formats.facts(trip).join('　')}</small>
      </span>
      <small>{formats.phase(trip.phase)}</small>
    </Link>
  );
}

/** Swiping sideways over a photo goes to the neighbour. Moving up and down still scrolls. */
function useSwipe(onStep: (step: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number }>(null);
  return {
    onPointerDown(event: React.PointerEvent) {
      start.current = event.button ? null : { x: event.clientX, y: event.clientY };
    },
    onPointerUp(event: React.PointerEvent) {
      if (!start.current) return;
      const [x, y] = [event.clientX - start.current.x, event.clientY - start.current.y];
      start.current = null;
      if (Math.abs(x) > 50 && Math.abs(x) > 1.5 * Math.abs(y)) onStep(x < 0 ? 1 : -1);
    },
  };
}

/** During a trip, what comes next answers most questions without opening it. */
function Next({ trip }: { trip: TripView }) {
  const t = useTranslations('home');
  const formats = useFormats();
  const { next } = trip;
  if (!next) return null;
  const { payload } = next.record;
  const day = formats.relativeDay(next.day, trip.timeZone) ?? formats.day(next.day);
  const label = Date.parse(payload.start) <= Date.now() ? t('now') : `${t('next')} · ${day}`;
  return (
    <Link
      to="/$tripId"
      params={{ tripId: trip.record.id }}
      search={{ view: 'plan', day: next.day }}
      className="next"
    >
      <span className="stop-mark">
        <KindIcon kind={kindOf(payload.itineraryV1.kind)} />
      </span>
      <span>
        <small>{label}</small>
        <b>{payload.title}</b>
        {payload.itineraryV1.place && <small>{payload.itineraryV1.place}</small>}
      </span>
      <time className="t-num" dateTime={payload.start}>
        {formats.clock(payload.start, payload.itineraryV1.timeZone)}
      </time>
    </Link>
  );
}
