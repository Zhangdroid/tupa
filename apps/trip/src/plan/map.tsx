import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { stepBack } from '@tupa/app-web/app/back';
import { useTranslations } from '@tupa/app-web/i18n';
import { TupaMap, type MapHandle, type MapPlace } from '@tupa/app-web/map';
import { usePoint, useSpots } from '@tupa/app-web/world';
import { enterPart, Icon } from '@tupa/controls';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNow } from '../app/clock';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { linksTo, mapLinks } from '../core/maps';
import { type IdeaRecord, kindOf, type Stop, type TripView } from '../core/model';
import { spotOfIdea, unplaced } from '../core/spots';
import { today } from '../core/time';
import { useForms } from '../forms/sheets';
import { destinationNow } from '../trip/greeting';
import { StopMark, useNear } from './sight';

type Placed = MapPlace & { stop: Stop };
type PlacedIdea = MapPlace & { idea: IdeaRecord };

/** The choice beside the days that shows what has no day yet. */
const IDEAS = 'ideas';

/** Every plan with a position, its own or the one that was found for it, and those without one. */
function usePlaced(trip: TripView, look = true) {
  const wanted = useMemo(() => (look ? unplaced(trip) : []), [trip, look]);
  const found = useSpots(wanted, trip.destinations);
  const center = usePoint(destinationNow(trip, new Date(useNow())));
  return useMemo(() => {
    const placed: Placed[] = [];
    const lost: Stop[] = [];
    for (const stop of trip.days.flatMap(({ stops }) => stops)) {
      const { id, payload } = stop.record;
      const { kind, latitude, longitude } = payload.itineraryV1;
      const point =
        latitude !== undefined && longitude !== undefined ? { latitude, longitude } : found.get(id);
      if (point)
        placed.push({
          ...point,
          id,
          stop,
          way: stop.day,
          label: payload.title,
          sign: <KindIcon kind={kindOf(kind)} />,
        });
      // A missing answer is still on its way.
      else if (point === null) lost.push(stop);
    }
    return { placed, lost, center };
  }, [trip, found, center]);
}

/** The ideas that are somewhere, and those that nobody could find. */
function useIdeas(trip: TripView, choosing: boolean) {
  const wanted = useMemo(() => trip.ideas.flatMap((idea) => spotOfIdea(idea) ?? []), [trip]);
  const found = useSpots(wanted, trip.destinations);
  return useMemo(() => {
    const placed: PlacedIdea[] = [];
    const lost: IdeaRecord[] = [];
    for (const idea of trip.ideas) {
      const { name, kind, location } = idea.payload;
      const point = location
        ? { latitude: location.lat, longitude: location.lng }
        : found.get(idea.id);
      // Among the plans of a day it has to look like something else.
      const sign = choosing ? <KindIcon kind={kindOf(kind)} /> : <Icon name="idea" />;
      if (point) placed.push({ ...point, id: idea.id, idea, label: name, sign });
      else if (point === null) lost.push(idea);
    }
    return { placed, lost };
  }, [trip, found, choosing]);
}

/** Where the trip goes, as a picture on its page. It opens the map to move around in. */
export function TripMap({ trip }: { trip: TripView }) {
  const t = useTranslations('trip');
  const [card, near] = useNear<HTMLAnchorElement>();
  const { placed, lost, center } = usePlaced(trip, near);
  const known = placed.length > 0 || !!center;
  const [nowhere, setNowhere] = useState(false);
  useEffect(() => {
    if (known) return setNowhere(false);
    if (!near) return;
    // A place may still be on its way.
    const timer = setTimeout(() => setNowhere(true), 4000);
    return () => clearTimeout(timer);
  }, [known, near]);
  // A trip that says nothing about where it goes has no map.
  if (!trip.destinations.length && !trip.days.some(({ stops }) => stops.length)) return null;
  return (
    <Link
      ref={card}
      to="/$tripId"
      params={{ tripId: trip.record.id }}
      search={{ view: 'map' }}
      resetScroll={false}
      className="map-card"
      data-nowhere={nowhere || undefined}
      aria-label={t('map')}
    >
      {near && !nowhere && (
        <TupaMap
          places={placed}
          center={center}
          several={(count) => t('places', { count })}
          room={{ top: 84, right: 44, bottom: 30, left: 44 }}
        />
      )}
      <span className="map-label">
        <Icon name="pin" />
        {placed.length || !lost.length
          ? placed.length
            ? t('places', { count: placed.length })
            : t('map')
          : t('unplaced', { count: lost.length })}
      </span>
      {nowhere && lost.length > 0 && !trip.readOnly && <small>{t('unplacedBody')}</small>}
    </Link>
  );
}

/** The whole map. A day shows its own way, and its plans pass by below. */
export function MapPage({ trip, day: asked }: { trip: TripView; day?: string | undefined }) {
  const t = useTranslations();
  const formats = useFormats();
  const open = useForms();
  const router = useRouter();
  const navigate = useNavigate();
  const { placed, lost, center } = usePlaced(trip);
  const now = today(trip.timeZone);
  const [day, setDay] = useState(
    () => asked ?? (trip.phase.kind === 'now' && trip.days.some((d) => d.day === now) ? now : ''),
  );
  const ideas = useIdeas(trip, day === IDEAS);
  const everything = useMemo(() => [...placed, ...ideas.placed], [placed, ideas]);
  // Someone who opens it on the way wants the next place, not the first one of the morning.
  const next =
    trip.phase.kind === 'now' && trip.next?.day === day ? trip.next.record.id : undefined;
  const [chosen, setChosen] = useState(next);
  const page = useRef<HTMLDivElement>(null);
  const map = useRef<MapHandle>(null);
  const row = useRef<HTMLDivElement>(null);

  const close = () => {
    const path = `/${trip.record.id}`;
    const plan = (href: string) => {
      const { pathname, searchParams } = new URL(href, location.origin);
      return pathname.endsWith(path) && searchParams.get('view') !== 'map';
    };
    if (!stepBack(router, plan))
      void navigate({
        to: '/$tripId',
        params: { tripId: trip.record.id },
        search: { view: 'plan' },
        replace: true,
      });
  };

  const leave = useRef(close);
  leave.current = close;
  // Not a native dialog, because the glass of a sheet that opens from here would stay below it.
  useEffect(() => {
    const below = [...document.querySelectorAll<HTMLElement>('.t-main, .t-dock')];
    for (const element of below) element.inert = true;
    const before = document.activeElement;
    page.current!.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) leave.current();
    };
    addEventListener('keydown', escape);
    return () => {
      removeEventListener('keydown', escape);
      for (const element of below) element.inert = false;
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  const ofDay = (stop: Stop) => !day || stop.day === day;
  const shown = placed.filter(({ stop }) => ofDay(stop));
  const missing = lost.filter(ofDay);
  // An idea stays in the background until someone wants to see the ideas. One that was pressed has
  // its card beside those of the day.
  const thoughts = ideas.placed.filter(({ id }) => day === IDEAS || id === chosen);
  const quiet = useMemo(
    () =>
      new Set([
        ...(day ? placed.filter(({ stop }) => stop.day !== day) : []).map(({ id }) => id),
        ...(day === IDEAS ? [] : ideas.placed).map(({ id }) => id),
      ]),
    [placed, ideas, day],
  );
  const turn = (to: string) => {
    setDay(to);
    setChosen(undefined);
    const there = to === IDEAS ? ideas.placed : placed.filter(({ stop }) => !to || stop.day === to);
    map.current?.show(there.length ? there : placed);
  };
  // The card of the next plan waits in sight. Places that had to be looked up come a moment later.
  const arrived = useRef(false);
  useLayoutEffect(() => {
    const card = !arrived.current && row.current!.querySelector(`[data-stop="${next}"]`);
    if (!card) return;
    arrived.current = true;
    card.scrollIntoView({ behavior: 'instant', inline: 'center', block: 'nearest' });
  }, [next, placed]);
  // Another day begins with its first card. The cards come in softly, before anyone sees them change.
  const dayOfCards = useRef(day);
  useLayoutEffect(() => {
    if (dayOfCards.current === day) return;
    dayOfCards.current = day;
    if (!chosen) row.current!.scrollTo({ left: 0, behavior: 'instant' });
    enterPart([row.current!]);
  }, [day]);

  const choose = (id: string | undefined) => {
    const place = placed.find((one) => one.id === id);
    if (place && !ofDay(place.stop)) setDay(place.stop.day);
    setChosen(id);
    if (id)
      requestAnimationFrame(() =>
        row.current
          ?.querySelector(`[data-stop="${id}"]`)
          ?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }),
      );
  };
  return createPortal(
    <div
      ref={page}
      className="map-page"
      role="dialog"
      aria-modal="true"
      aria-label={t('trip.map')}
      tabIndex={-1}
    >
      <TupaMap
        ref={map}
        places={everything}
        center={center}
        quiet={quiet}
        chosen={chosen}
        onChoose={choose}
        several={(count) => t('trip.places', { count })}
        room={{ top: 150, right: 56, bottom: 190, left: 56 }}
      />
      <header className="map-top">
        <button type="button" className="round" aria-label={t('common.close')} onClick={close}>
          <Icon name="close" />
        </button>
        {trip.days.length > 1 && (
          <nav aria-label={t('trip.days')}>
            <button type="button" aria-pressed={!day} onClick={() => turn('')}>
              {t('trip.allDays')}
            </button>
            {trip.ideas.length > 0 && (
              <button type="button" aria-pressed={day === IDEAS} onClick={() => turn(IDEAS)}>
                {t('trip.ideas')}
              </button>
            )}
            {trip.days.map((item) => (
              <button
                key={item.day}
                type="button"
                aria-pressed={item.day === day}
                aria-label={formats.longDay(item.day)}
                data-empty={!placed.some(({ stop }) => stop.day === item.day) || undefined}
                onClick={() => turn(item.day)}
              >
                <small>{formats.weekday(item.day)}</small>
                <b className="t-num">{Number(item.day.slice(8))}</b>
              </button>
            ))}
          </nav>
        )}
      </header>
      <div className="map-row" ref={row}>
        {shown.map(({ stop, id }) => (
          <article key={id} data-stop={id} data-chosen={id === chosen || undefined}>
            <button
              type="button"
              aria-current={id === chosen || undefined}
              onClick={() => {
                // The first press shows where it is, the next one opens it.
                if (id === chosen) return open({ kind: 'view', trip, view: stop });
                choose(id);
                map.current?.show(placed.filter((one) => one.id === id));
              }}
            >
              <StopMark stop={stop} />
              <span>
                <b>{stop.record.payload.title}</b>
                <small className="t-num">
                  {[
                    !day && formats.day(stop.day),
                    stop.record.payload.anytime ? t('trip.anytime') : formats.start(stop.record),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
            </button>
            <a
              className="round"
              href={mapLinks(stop.record, trip.destinations[0]?.name).google}
              target="_blank"
              rel="noreferrer"
              aria-label={t('stop.directions', { title: stop.record.payload.title })}
            >
              <Icon name="directions" />
            </a>
          </article>
        ))}
        {thoughts.map(({ id, idea, latitude, longitude }) => {
          const { name, address, kind, notes } = idea.payload;
          const spot = { title: name, address, latitude, longitude };
          return (
            <article key={id} data-stop={id} data-chosen={id === chosen || undefined}>
              <button
                type="button"
                aria-current={id === chosen || undefined}
                onClick={() => {
                  if (id === chosen && !trip.readOnly) return open({ kind: 'stop', trip, idea });
                  choose(id);
                  map.current?.show(ideas.placed.filter((one) => one.id === id));
                }}
              >
                <span className="stop-mark">
                  <KindIcon kind={kindOf(kind)} />
                </span>
                <span>
                  <b>{name}</b>
                  <small>{notes?.split('\n')[0] || t('trip.ideas')}</small>
                </span>
              </button>
              <a
                className="round"
                href={linksTo(spot, trip.destinations[0]?.name).google}
                target="_blank"
                rel="noreferrer"
                aria-label={t('stop.directions', { title: name })}
              >
                <Icon name="directions" />
              </a>
            </article>
          );
        })}
        {day === IDEAS && ideas.lost.length > 0 && (
          <article className="map-lost">
            <b>{t('trip.unplacedIdeas', { count: ideas.lost.length })}</b>
            {!trip.readOnly && <small>{t('trip.unplacedBody')}</small>}
            <span>
              {ideas.lost.map((idea) => (
                <button
                  key={idea.id}
                  type="button"
                  disabled={trip.readOnly}
                  onClick={() => open({ kind: 'stop', trip, idea })}
                >
                  {idea.payload.name}
                </button>
              ))}
            </span>
          </article>
        )}
        {missing.length > 0 && (
          <article className="map-lost">
            <b>{t('trip.unplaced', { count: missing.length })}</b>
            {!trip.readOnly && <small>{t('trip.unplacedBody')}</small>}
            <span>
              {missing.map((stop) => (
                <button
                  key={stop.record.id}
                  type="button"
                  onClick={() =>
                    open(
                      trip.readOnly
                        ? { kind: 'view', trip, view: stop }
                        : { kind: 'stop', trip, stop: stop.record },
                    )
                  }
                >
                  {stop.record.payload.title}
                </button>
              ))}
            </span>
          </article>
        )}
      </div>
    </div>,
    document.querySelector('.t-main')!.parentElement!,
  );
}
