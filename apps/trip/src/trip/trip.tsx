import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { Button, Card, Icon, pageTransitionTo, Segmented } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Degrees, Living, skyOf } from '@tupa/app-web/moment';
import { usePhotoPage } from '@tupa/app-web/photo';
import { useSnapshot } from '@tupa/app-web/records';
import { useEffect, useMemo } from 'react';
import { Empty, useArrival } from '@tupa/app-web/parts';
import { useFormats } from '../app/format';
import { sceneOf, SceneSlot } from '@tupa/app-web/scene';
import { openingDay, readTrip, type TripView } from '../core/model';
import { useForms } from '../forms/sheets';
import { Ideas } from '../ideas/ideas';
import { List } from '../list/list';
import { Money } from '../money/money';
import { DayStrip } from '../plan/day-strip';
import { Timeline } from '../plan/timeline';

import { Greeting, useTripWeather } from './greeting';
import { Head } from './head';

const route = getRouteApi('/$tripId');

export function Trip() {
  const t = useTranslations();
  const formats = useFormats();
  const open = useForms();
  const { records } = useSnapshot();
  const { tripId } = route.useParams();
  const { view, day, add } = route.useSearch();
  const navigate = useNavigate();
  const trip = useMemo(() => readTrip(records, tripId), [records, tripId]);

  const photo = trip?.record.payload.photo;
  const onPhoto = usePhotoPage(photo);

  // Only the page below the title moves from one tab to another.
  const changedTab = useArrival(view) !== '';

  useEffect(() => {
    if (trip) document.title = trip.title;
    return () => {
      document.title = 'Trip';
    };
  }, [trip]);

  if (!trip)
    return (
      <div className="page">
        <Empty
          title={t('trip.notFound')}
          body={t('trip.notFoundBody')}
          action={t('trip.back')}
          onAction={() => void navigate({ to: '/' })}
        />
      </div>
    );

  return (
    <div className="trip" data-photo={onPhoto || undefined}>
      <header className="trip-head">
        <div className="trip-bar" {...(onPhoto && { 'data-theme': 'dark' })}>
          <Link to="/" search={{ at: tripId }} className="back" aria-label={t('trip.back')}>
            <Icon name="left" />
          </Link>
          <Button variant="ghost" onClick={() => open({ kind: 'trip', trip })}>
            {t('common.edit')}
          </Button>
        </div>
        {!onPhoto && (
          <SceneSlot scene={sceneOf(trip.record.payload.scene)} className="trip-scene" />
        )}
        <div className="trip-title" data-quiet data-page={changedTab ? undefined : ''}>
          <Head
            photo={onPhoto ? photo : undefined}
            title={<h1 className="t-title">{trip.title}</h1>}
          >
            <Greeting trip={trip} onOpen={(view) => open({ kind: 'view', trip, view })} />
          </Head>
        </div>
      </header>
      <Card className="trip-card" data-quiet>
        <p className="facts">
          {[formats.phase(trip.phase), ...formats.facts(trip)].map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </p>
        <div className="trip-view" key={view} data-page>
          {view === 'plan' && <Plan trip={trip} day={day} />}
          {view === 'ideas' && (
            <Ideas
              trip={trip}
              onOpen={(idea) => open({ kind: 'stop', trip, idea })}
              onSchedule={(idea) => open({ kind: 'stop', trip, idea, day: openingDay(trip) })}
              onAdd={() => open({ kind: 'stop', trip })}
            />
          )}
          {view === 'money' && (
            <Money
              trip={trip}
              onOpen={(purchase) => open({ kind: 'expense', trip, purchase })}
              onAdd={() => open({ kind: 'expense', trip })}
            />
          )}
          {view === 'list' && <List trip={trip} focus={add ?? false} />}
        </div>
      </Card>
    </div>
  );
}

function Plan({ trip, day: asked }: { trip: TripView; day: string | undefined }) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const open = useForms();
  const navigate = useNavigate();
  const day = trip.days.some((item) => item.day === asked) ? asked : openingDay(trip);
  const arrival = useArrival(day);
  const forecast = useTripWeather(trip)?.days.find((item) => item.day === day);
  const choose = (next: string) =>
    void navigate({
      to: '/$tripId',
      params: { tripId: trip.record.id },
      search: { view: 'plan', day: next },
      replace: true,
      resetScroll: false,
    });

  if (!day)
    return (
      <Empty
        title={t('undated')}
        body={t('undatedBody')}
        action={t('setDates')}
        onAction={() => open({ kind: 'trip', trip })}
      />
    );
  const { stops } = trip.days.find((item) => item.day === day)!;
  const { startDay, endDay } = trip.details;
  const outside = !startDay || day < startDay || day > (endDay ?? startDay);
  const position = trip.days.findIndex((item) => item.day === day) + 1;
  const stays = trip.days
    .flatMap((item) => item.stops)
    .filter(
      (stop) =>
        stop.record.payload.itineraryV1.kind === 'stay' && stop.day < day && stop.endDay! >= day,
    );

  return (
    <>
      {trip.days.length > 1 &&
        (trip.days.length <= 7 ? (
          <Segmented
            size="large"
            surface="bar"
            aria-label={t('days')}
            value={day}
            onValueChange={choose}
            items={trip.days.map((item) => ({
              value: item.day,
              label: (
                <>
                  <small>{formats.weekday(item.day)}</small>
                  <span className="t-num">{Number(item.day.slice(8))}</span>
                </>
              ),
            }))}
          />
        ) : (
          <DayStrip trip={trip} day={day} label={t('days')} onChange={choose} />
        ))}
      <section key={day} className={`day ${arrival}`}>
        <header>
          <h2 className="t-heading">
            {formats.longDay(day)}
            {forecast && (
              <span className="forecast">
                <Living {...skyOf(forecast.condition, true)} />
                <Degrees celsius={forecast.high} />
              </span>
            )}
          </h2>
          <p>
            {outside ? t('outside') : t('day', { day: position })}
            {stays.map((stop) => (
              <span key={stop.record.id}>
                {t(stop.endDay === day ? 'leaving' : 'staying', {
                  title: stop.record.payload.itineraryV1.place ?? stop.record.payload.title,
                })}
              </span>
            ))}
          </p>
        </header>
        {stops.length ? (
          <Timeline
            stops={stops}
            day={day}
            timeZone={trip.timeZone}
            onOpen={(view) => open({ kind: 'view', trip, view })}
          />
        ) : (
          <Empty
            title={t('emptyDay')}
            body={t('emptyDayBody')}
            {...(trip.ideas.length
              ? {
                  action: t('ideas'),
                  onAction: () =>
                    void navigate({
                      to: '/$tripId',
                      params: { tripId: trip.record.id },
                      search: { view: 'ideas', day },
                      replace: true,
                      viewTransition: pageTransitionTo('forward'),
                    }),
                }
              : {})}
          />
        )}
      </section>
    </>
  );
}
