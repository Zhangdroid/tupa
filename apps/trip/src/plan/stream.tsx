import { Button, Card, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { DaySky, Degrees, degreesText, Living, skyOf } from '@tupa/app-web/moment';
import { Empty } from '@tupa/app-web/parts';
import { useEffect } from 'react';
import { useFormats } from '../app/format';
import type { Stop, TripView } from '../core/model';
import { today } from '../core/time';
import { useForms } from '../forms/sheets';
import { useTripWeather } from '../trip/greeting';
import { showDay } from './day-rail';
import { Timeline } from './timeline';

/** Every day of the trip, one after another. `asked` is the day someone came for. */
export function Stream({ trip, asked }: { trip: TripView; asked: string | undefined }) {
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
    <Day key={day} trip={trip} day={day} stops={stops} />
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
  const forecast = useTripWeather(trip)?.days.find((item) => item.day === day);
  const { startDay, endDay } = trip.details;
  const outside = !startDay || day < startDay || day > (endDay ?? startDay);
  const position = trip.days.findIndex((item) => item.day === day) + 1;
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
          {[formats.month(day), outside ? t('outside') : t('day', { day: position })].join(' · ')}
        </small>
      </span>
      {forecast && (
        <span className="forecast">
          <Living {...skyOf(forecast.condition, true)} />
          <Degrees celsius={forecast.high} />
          <small className="t-num">{degreesText(forecast.low)}</small>
        </span>
      )}
    </>
  );
  const plans = (
    <>
      {stops.length > 0 && (
        <Timeline
          stops={stops}
          day={day}
          timeZone={trip.timeZone}
          near={trip.destinations[0]?.name}
          focus={trip.phase.kind === 'now' && day === now ? trip.next : undefined}
          onFill={(time) => open({ kind: 'stop', trip, day, time })}
          onOpen={(view) => open({ kind: 'view', trip, view })}
        />
      )}
      {nights.map((stop) => (
        <button
          key={stop.record.id}
          type="button"
          className="night"
          onClick={() => open({ kind: 'view', trip, view: stop })}
        >
          <Icon name="bed" />
          {t('staying', {
            title: stop.record.payload.itineraryV1.place ?? stop.record.payload.title,
          })}
        </button>
      ))}
    </>
  );
  // During a trip, the days that are over fold up. They open with one tap.
  const over = trip.phase.kind === 'now' && day < now;
  return (
    <Card as="section" id={`day-${day}`} className="day" data-today={day === now || undefined}>
      {forecast && <DaySky condition={forecast.condition} seed={day} />}
      {over ? (
        <details>
          <summary className="day-head">
            {head}
            <Icon name="down" />
          </summary>
          {plans}
        </details>
      ) : (
        <>
          <header className="day-head">
            {head}
            {!stops.length && (
              <Button
                variant="ghost"
                aria-label={t('addPlan')}
                onClick={() => open({ kind: 'stop', trip, day })}
              >
                <Icon name="plus" />
                {!forecast && t('addPlan')}
              </Button>
            )}
          </header>
          {plans}
        </>
      )}
    </Card>
  );
}
