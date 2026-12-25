import { Link } from '@tanstack/react-router';
import { Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Degrees, Living, skyOf } from '@tupa/app-web/moment';
import { Faces } from '@tupa/app-web/parts';
import { photoAddress, preparePhoto } from '@tupa/app-web/photo';
import { coverOf, sceneOf } from '@tupa/app-web/scene';
import { useState } from 'react';
import { useNow } from '../app/clock';
import { useFormats } from '../app/format';
import { useTripPhoto } from '../app/photo';
import { useTrip } from '../app/trips';
import { KindIcon } from '../app/kinds';
import { faceOf, kindOf, type TripSummary, type TripView } from '../core/model';
import { deviceZone } from '../core/time';
import { useTripWeather } from '../trip/greeting';
import { useShared } from '../trip/shared';

/** A trip as its photo, or as a still picture of its scene. The one under way, or the nearest, is large and says what comes next. */
export function Poster({ trip, feature = false }: { trip: TripSummary; feature?: boolean }) {
  const t = useTranslations();
  const formats = useFormats();
  const { scene } = trip.record.payload;
  const photo = useTripPhoto(trip.record);
  const [failed, setFailed] = useState(false);
  const shown = photo && !failed ? photo : undefined;
  const shared = useShared(trip.record.id);
  const people = trip.people.map(faceOf);
  const { startDay, endDay } = trip.details;
  // The name of the trip often says its places already.
  const names = trip.destinations.map(({ name }) => name);
  const places = names.every((name) => trip.title.includes(name))
    ? names.length === 1 && trip.destinations[0]!.detail
    : names.join(formats.comma);
  return (
    <article
      className="poster"
      data-feature={feature || undefined}
      data-theme="dark"
      ref={shared.ref}
      onPointerDown={() => photo && preparePhoto(photo)}
      onPointerEnter={() => photo && preparePhoto(photo)}
    >
      {/* The large one stands upright on a phone and lies in a wider window. */}
      <picture>
        {feature && (
          <source
            media="(max-width: 719px)"
            srcSet={shown ? photoAddress(shown, 1000, 0.72) : coverOf(sceneOf(scene), 'tall')}
          />
        )}
        <img
          className="poster-photo"
          src={shown ? photoAddress(shown, feature ? 1800 : 1200) : coverOf(sceneOf(scene), 'wide')}
          alt=""
          data-drawn={shown ? undefined : ''}
          style={{ background: shown?.color }}
          onError={() => shown && setFailed(true)}
        />
      </picture>
      <Link
        className="poster-link"
        to="/$tripId"
        params={{ tripId: trip.record.id }}
        search={{ view: 'plan' }}
        aria-label={trip.title}
        onClick={shared.onOpen}
      />
      <div className="poster-top">
        <span className="chip">
          {feature ? (
            <Moment trip={trip} />
          ) : (
            <b>
              {trip.phase.kind === 'upcoming' && trip.phase.days < 1
                ? t('common.today')
                : formats.phase(trip.phase)}
            </b>
          )}
        </span>
        {people.length > 1 && (
          <Faces people={people} label={t('trip.people', { count: people.length })} />
        )}
      </div>
      <div className="poster-words">
        <p>
          {[
            startDay && formats.range(startDay, endDay ?? startDay),
            places,
            trip.owner && t('trip.by', { name: trip.owner }),
          ]
            .filter(Boolean)
            // The dot stays at the end of a line and never begins one.
            .join('\u00a0· ')}
        </p>
        <h2 className={feature ? 't-title' : ''}>{trip.title}</h2>
        {feature && <Next id={trip.record.id} />}
      </div>
    </article>
  );
}

/** How far along the trip is, and what the clock and the sky say there. */
function Moment({ trip }: { trip: TripSummary }) {
  const formats = useFormats();
  const now = useNow();
  const weather = useTripWeather(trip);
  return (
    <>
      <b>{formats.phase(trip.phase)}</b>
      {trip.timeZone !== deviceZone() && (
        <span className="t-num">{formats.clock(new Date(now).toISOString(), trip.timeZone)}</span>
      )}
      {weather && (
        <span>
          <Degrees celsius={weather.now.temperature} />{' '}
          <Living {...skyOf(weather.now.condition, weather.now.daylight)} />
        </span>
      )}
    </>
  );
}

/** What comes next answers most questions without opening the trip. */
function Next({ id }: { id: string }) {
  const trip = useTrip(id);
  if (!trip?.next) return null;
  return <NextPlan trip={trip} />;
}

export function NextPlan({ trip }: { trip: TripView }) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const now = useNow();
  const next = trip.next!;
  const { payload } = next.record;
  const on = Date.parse(payload.start) <= now;
  const day = formats.relativeDay(next.day, trip.timeZone);
  return (
    <Link
      to="/$tripId"
      params={{ tripId: trip.record.id }}
      search={{ view: 'plan', day: next.day }}
      // The page opens at that day and not at its top.
      resetScroll={false}
      className="next"
    >
      <span className="stop-mark">
        <KindIcon kind={kindOf(payload.itineraryV1.kind)} />
      </span>
      <span>
        <small>
          {on ? t('nowOn') : t(trip.phase.kind === 'upcoming' ? 'firstPlan' : 'upNext')}
        </small>
        <b>{payload.title}</b>
      </span>
      <span>
        {(day || trip.phase.kind !== 'now') && <small>{day ?? formats.day(next.day)}</small>}
        <time className="t-num" dateTime={payload.start}>
          {formats.start(next.record)}
        </time>
      </span>
      <Icon name="right" />
    </Link>
  );
}
