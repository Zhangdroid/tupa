import { Card, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { DaySky, Degrees, degreesText, Living, skyOf } from '@tupa/app-web/moment';
import { Empty } from '@tupa/app-web/parts';
import { Fragment, type ReactNode, useEffect } from 'react';
import { useFormats } from '../format';
import { citiesOf } from '../../core/brief';
import type { Stop, TripView } from '../../core/model';
import { today } from '../../core/time';
import { useForms } from '../forms/sheets';
import { useTripDayWeather } from '../trip/greeting';
import { showDay } from './day-rail';
import { halfOf, Timeline } from './timeline';

/**
 * Every day of the trip, one after another. `asked` is the day someone came for. What is inside
 * stands below today.
 */
export function Stream({
  trip,
  asked,
  children,
}: {
  trip: TripView;
  asked: string | undefined;
  children?: ReactNode;
}) {
  const t = useTranslations('trip');
  const open = useForms();
  useEffect(() => {
    if (asked) showDay(asked, 'instant');
  }, [asked]);

  if (!trip.days.length)
    return (
      <Card>
        <Empty
          title={t(trip.readOnly ? 'noDates' : 'undated')}
          {...(!trip.readOnly && {
            body: t('undatedBody'),
            action: t('setDates'),
            onAction: () => open({ kind: 'trip', trip }),
          })}
        />
      </Card>
    );
  const now = today(trip.timeZone);
  const days = trip.days.map(({ day, stops }) => (
    <Fragment key={day}>
      <Day trip={trip} day={day} stops={stops} />
      {day === now && children}
    </Fragment>
  ));
  // The days that are over share one line, so that today is never far away.
  const over = trip.phase.kind === 'now' ? trip.days.filter(({ day }) => day < now).length : 0;
  if (over < 2) return <div className="stream">{days}</div>;
  return (
    <div className="stream">
      <details className="behind">
        <summary>
          <Card className="behind-head">
            <b>{t('behind', { count: over })}</b>
            <Icon name="down" />
          </Card>
        </summary>
        <div className="stream">{days.slice(0, over)}</div>
      </details>
      {days.slice(over)}
    </div>
  );
}

function Day({ trip, day, stops }: { trip: TripView; day: string; stops: Stop[] }) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const open = useForms();
  const now = today(trip.timeZone);
  const weather = useTripDayWeather(trip, day);
  const { startDay, endDay } = trip.details;
  const outside = !startDay || day < startDay || day > (endDay ?? startDay);
  const position = trip.days.findIndex((item) => item.day === day) + 1;
  const cities = citiesOf(trip, day)
    .map(({ name }) => name)
    .join(formats.comma);
  // Where the night is spent, unless the plans of this day say so themselves.
  const nights = trip.days
    .flatMap((item) => item.stops)
    .filter(
      ({ day: from, endDay: to, record }) =>
        record.payload.itineraryV1.kind === 'stay' && from < day && to! > day,
    );

  const head = (
    <>
      <span className="day-number t-num">{Number(day.slice(8))}</span>
      <span>
        <b className="t-heading">
          {formats.relativeDay(day, trip.timeZone) ?? formats.weekdayLong(day)}
        </b>
        <small>
          {[
            // Where the city changes, it is worth more than the month, which rarely does.
            (!cities || position === 1 || day.endsWith('-01')) && formats.month(day),
            // A trip without dates has no inside either.
            outside ? startDay && t('outside') : t('day', { day: position }),
            cities,
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </span>
      {weather && (
        <span className="forecast">
          <span>
            <Living {...skyOf(weather.condition, true)} />
            <Degrees celsius={weather.high} />
            <small className="t-num">{degreesText(weather.low)}</small>
          </span>
          {weather.kind === 'usual' && <em>{t('usual')}</em>}
        </span>
      )}
    </>
  );
  const over = trip.phase.kind === 'past' || day < now;
  const adds = !trip.readOnly && !over;
  const plans = (
    <>
      {!stops.length && adds && (
        <button
          type="button"
          className="day-line"
          onClick={() => open({ kind: 'stop', trip, day })}
        >
          <Icon name="plus" />
          {t('addPlan')}
        </button>
      )}
      {stops.length > 0 && (
        <Timeline
          stops={stops}
          day={day}
          trip={trip}
          focus={trip.phase.kind === 'now' && day === now ? trip.next : undefined}
          onFill={adds ? (time) => open({ kind: 'stop', trip, day, time }) : undefined}
          last={day === trip.details.endDay}
          onOpen={(view) => open({ kind: 'view', trip, view })}
        />
      )}
      {nights.map((stop) => (
        <button
          key={stop.record.id}
          type="button"
          className="day-line"
          onClick={() => open({ kind: 'view', trip, view: stop })}
        >
          <Icon name="bed" />
          {t(day === now ? 'staying' : 'stayingOn', { title: stop.record.payload.title })}
        </button>
      ))}
    </>
  );
  // During a trip, the days that are over fold up. They open with one tap.
  const folds = trip.phase.kind === 'now' && day < now;
  return (
    <Card
      as="section"
      id={`day-${day}`}
      className="day"
      data-today={day === now || undefined}
      data-half={halfOf(formats.clock) || undefined}
    >
      {weather && <DaySky condition={weather.condition} seed={day} />}
      {folds ? (
        <details>
          <summary className="day-head">
            {head}
            <Icon name="down" />
          </summary>
          {plans}
        </details>
      ) : (
        <>
          <header className="day-head">{head}</header>
          {plans}
        </>
      )}
    </Card>
  );
}
