import { getRouteApi, Link, Navigate, useLocation, useNavigate } from '@tanstack/react-router';
import { Button, Grow, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { HomePage } from '@tupa/app-web/home';
import { Empty } from '@tupa/app-web/parts';
import { photoAddress } from '@tupa/app-web/photo';
import { useSnapshot } from '@tupa/app-web/records';
import { coverOf, sceneOf, SceneSlot } from '@tupa/app-web/scene';
import { Fragment, useEffect, useState } from 'react';
import { useFormats } from '../app/format';
import { useTripPhoto } from '../app/photo';
import { useTrips, useTripsKnown } from '../app/trips';
import { isLink } from '../core/link';
import type { TripSummary } from '../core/model';
import { useForms } from '../forms/sheets';
import { Poster } from './poster';

const route = getRouteApi('/');

export function Home() {
  const { join } = route.useSearch();
  return join ? <Joining zoneId={join} /> : <Trips />;
}

/** Someone comes straight from an invitation. Their trip opens as soon as it is on this device. */
function Joining({ zoneId }: { zoneId: string }) {
  const t = useTranslations('trip');
  const { ready, sync } = useSnapshot();
  const trip = useTrips().find((one) => one.zoneId === zoneId);
  if (trip)
    return (
      <Navigate
        to="/$tripId"
        params={{ tripId: trip.record.id }}
        search={{ view: 'plan' }}
        replace
      />
    );
  // It was withdrawn in the meantime, or it needs a connection first.
  if (ready && sync !== 'syncing') return <Trips />;
  return (
    <div className="page">
      <Empty title={t('opening')} body={t('openingBody')} />
    </div>
  );
}

function Trips() {
  const t = useTranslations();
  const open = useForms();
  const trips = useTrips();
  const { ready } = useSnapshot();
  const { hash } = useLocation();
  const navigate = useNavigate();
  // A link of an assistant ends in the plan itself. It waits until the trips are here.
  useEffect(() => {
    if (!ready || !isLink(hash)) return;
    open({ kind: 'import', link: hash });
    void navigate({ to: '/', replace: true });
  }, [ready, hash, open, navigate]);
  const past = trips.filter((trip) => trip.phase.kind === 'past');
  const ahead = trips.filter((trip) => trip.phase.kind !== 'past');
  const isNew = trips.length === 0;
  const known = useTripsKnown();

  return (
    <HomePage
      title={ahead.length ? t('home.title') : undefined}
      door={isNew}
      onSettings={() => open({ kind: 'settings' })}
    >
      {ahead.length > 0 ? (
        <Grow>
          <div className="posters">
            {ahead.map((trip, index) => (
              <Poster key={trip.record.id} trip={trip} feature={index === 0} />
            ))}
          </div>
        </Grow>
      ) : known ? (
        <div className="home-empty" data-after={past.length > 0 || undefined}>
          {isNew && <SceneSlot scene="arch" className="home-scene" />}
          <div data-quiet>
            <h1 className={isNew ? 't-display' : 't-title'}>{t('home.empty')}</h1>
            <p className="t-lead">{t('home.emptyBody')}</p>
            <Button variant="primary" onClick={() => open({ kind: 'trip' })}>
              {t('home.new')}
            </Button>
          </div>
          {/* With nothing ahead, the places that people have been are the page. */}
          {past[0] && <Poster trip={past[0]} />}
        </div>
      ) : null}
      {past.length > 1 && !ahead.length && (
        <div className="memories">
          {past.slice(1).map((trip) => (
            <Poster key={trip.record.id} trip={trip} />
          ))}
        </div>
      )}
      {past.length > 0 && ahead.length > 0 && (
        <Grow>
          <details className="past">
            <summary className="t-heading">
              {t('home.past')}
              <small className="t-num">{past.length}</small>
              <Icon name="down" />
            </summary>
            <div>
              {past.map((trip) => (
                <Past key={trip.record.id} trip={trip} />
              ))}
            </div>
          </details>
        </Grow>
      )}
    </HomePage>
  );
}

/** A finished trip steps back to one line with its photo. */
function Past({ trip }: { trip: TripSummary }) {
  const formats = useFormats();
  const { scene } = trip.record.payload;
  const photo = useTripPhoto(trip.record);
  const [failed, setFailed] = useState(false);
  return (
    <Link to="/$tripId" params={{ tripId: trip.record.id }} search={{ view: 'plan' }}>
      <span className="thumb">
        {photo && !failed ? (
          <img
            src={photoAddress(photo, 240)}
            alt=""
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          <img src={coverOf(sceneOf(scene), 'wide')} alt="" loading="lazy" data-drawn />
        )}
      </span>
      <span>
        <b>{trip.title}</b>
        <small>
          {formats.facts(trip).map((fact, index) => (
            <Fragment key={fact}>
              {index > 0 && ' · '}
              <span>{fact}</span>
            </Fragment>
          ))}
        </small>
      </span>
      <Icon name="right" />
    </Link>
  );
}
