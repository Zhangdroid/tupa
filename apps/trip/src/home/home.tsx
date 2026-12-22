import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { Button } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useSnapshot } from '@tupa/app-web/records';
import { useMemo } from 'react';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { sceneOf, SceneSlot, useSceneSwipe } from '@tupa/app-web/scene';
import { SyncNote, useArrival } from '@tupa/app-web/parts';
import { kindOf, readTrip, readTrips, type TripSummary } from '../core/model';
import { localClock } from '../core/time';
import { useForms } from '../forms/sheets';

const route = getRouteApi('/');

export function Home() {
  const t = useTranslations();
  const formats = useFormats();
  const navigate = useNavigate();
  const open = useForms();
  const { records } = useSnapshot();
  const { at } = route.useSearch();
  const trips = useMemo(() => readTrips(records), [records]);
  const index = Math.max(
    0,
    trips.findIndex((trip) => trip.record.id === at),
  );
  const trip = trips[index];
  const show = (next: number) =>
    void navigate({
      to: '/',
      search: { at: trips[next]!.record.id },
      replace: true,
      resetScroll: false,
    });
  const scenes = useMemo(() => trips.map((one) => sceneOf(one.record.payload.scene)), [trips]);
  const swipe = useSceneSwipe(scenes, index, show);
  const arrival = useArrival(trip?.record.id);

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
        </div>
      </div>
    );

  return (
    <div className="home">
      <SceneSlot scene={scenes[index]!} className="home-scene" {...swipe} />
      <div className="home-text" data-quiet data-page>
        <Link
          to="/$tripId"
          params={{ tripId: trip.record.id }}
          search={{ view: 'plan' }}
          className={`home-trip ${arrival}`}
          key={trip.record.id}
        >
          <span className="phase">{formats.phase(trip.phase)}</span>
          <h1 className="t-display">{trip.title}</h1>
          <span className="facts">
            {formats.facts(trip).map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </span>
        </Link>
        {trip.phase.kind === 'now' && (
          <Next key={`next${trip.record.id}`} trip={trip} arrival={arrival} />
        )}
        {trips.length > 1 && (
          <nav className="trips" aria-label={t('home.all')}>
            {trips.map((one, position) => (
              <Link
                key={one.record.id}
                to="/$tripId"
                params={{ tripId: one.record.id }}
                search={{ view: 'plan' }}
                data-current={position === index || undefined}
                // A mouse browses: the picture changes to the trip under it.
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse' && position !== index) show(position);
                }}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible') && position !== index)
                    show(position);
                }}
              >
                <b>{one.title}</b>
                <small>{formats.phase(one.phase)}</small>
              </Link>
            ))}
          </nav>
        )}
        <SyncNote />
      </div>
    </div>
  );
}

/** During a trip, what comes next answers most questions without opening it. */
function Next({ trip, arrival }: { trip: TripSummary; arrival: string }) {
  const t = useTranslations('home');
  const formats = useFormats();
  const { records } = useSnapshot();
  const next = useMemo(() => readTrip(records, trip.record.id)?.next, [records, trip.record.id]);
  if (!next) return null;
  const { payload } = next.record;
  const day = formats.relativeDay(next.day, trip.timeZone) ?? formats.day(next.day);
  const label = Date.parse(payload.start) <= Date.now() ? t('now') : `${t('next')} · ${day}`;
  return (
    <Link
      to="/$tripId"
      params={{ tripId: trip.record.id }}
      search={{ view: 'plan', day: next.day }}
      className={`next ${arrival}`}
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
        {localClock(payload.start, payload.itineraryV1.timeZone)}
      </time>
    </Link>
  );
}
