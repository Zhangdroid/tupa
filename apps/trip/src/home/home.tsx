import { getRouteApi, Link, Navigate } from '@tanstack/react-router';
import { Button, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty, SyncNote } from '@tupa/app-web/parts';
import { photoAddress } from '@tupa/app-web/photo';
import { useSnapshot } from '@tupa/app-web/records';
import { coverOf, sceneOf, SceneSlot } from '@tupa/app-web/scene';
import { Avatar } from '@tupa/app-web/settings';
import { useState } from 'react';
import { useFormats } from '../app/format';
import { useTripPhoto } from '../app/photo';
import { useTrips } from '../app/trips';
import type { TripSummary } from '../core/model';
import { deviceZone, today } from '../core/time';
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
  const formats = useFormats();
  const open = useForms();
  const trips = useTrips();
  const past = trips.filter((trip) => trip.phase.kind === 'past');
  const [first, ...ahead] = trips.filter((trip) => trip.phase.kind !== 'past');
  const authors = new Map(
    trips.flatMap(({ record: { payload } }) =>
      payload.photo ? [[payload.photo.author, payload.photo.authorUrl]] : [],
    ),
  );

  return (
    <div className="home">
      <header className="mast" data-page>
        <div>
          <p>{formats.longDay(today(deviceZone()))}</p>
          <h1 className="t-title">{t('home.title')}</h1>
        </div>
        <Avatar onClick={() => open({ kind: 'settings' })} />
      </header>
      {!trips.length && (
        <div className="home-empty">
          <SceneSlot scene="arch" className="home-scene" />
          <div data-quiet data-page>
            <h2 className="t-title">{t('home.empty')}</h2>
            <p className="facts">{t('home.emptyBody')}</p>
            <Button variant="primary" onClick={() => open({ kind: 'trip' })}>
              {t('home.new')}
            </Button>
          </div>
        </div>
      )}
      <div className="posters" data-page>
        {first && <Poster trip={first} feature />}
        {ahead.length + past.length > 0 && (
          <div>
            {ahead.length > 0 && <h2 className="t-heading">{t('home.upcoming')}</h2>}
            {ahead.map((trip) => (
              <Poster key={trip.record.id} trip={trip} />
            ))}
            {past.length > 0 && (
              <details className="past" open={!first || undefined}>
                <summary className="t-heading">
                  {t('home.past')}
                  <Icon name="down" />
                </summary>
                {past.map((trip) => (
                  <Past key={trip.record.id} trip={trip} />
                ))}
              </details>
            )}
          </div>
        )}
      </div>
      <SyncNote />
      {authors.size > 0 && (
        <p className="a-credit">
          {t.rich('photo.credits', {
            authors: () =>
              [...authors].map(([author, url], index) => (
                <span key={url}>
                  {index > 0 && ', '}
                  <a href={url} target="_blank" rel="noreferrer">
                    {author}
                  </a>
                </span>
              )),
          })}
        </p>
      )}
    </div>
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
        <small>{formats.facts(trip).join('　')}</small>
      </span>
      <Icon name="right" />
    </Link>
  );
}
