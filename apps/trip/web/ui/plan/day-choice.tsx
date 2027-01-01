import { useTranslations } from '@tupa/app-web/i18n';
import { useFormats } from '../format';
import type { TripView } from '../../core/model';
import { today } from '../../core/time';

/** The days that can still take a plan. A day that is over takes no more. */
export const daysToChoose = (trip: TripView) => {
  if (trip.readOnly) return [];
  if (trip.phase.kind !== 'now') return trip.days;
  const now = today(trip.timeZone);
  return trip.days.filter(({ day }) => day >= now);
};

/** The days of the trip as one row, to put something on one of them. */
export function DayChoice({
  days,
  onChoose,
}: {
  days: TripView['days'];
  onChoose: (day: string, button: HTMLElement) => void;
}) {
  const t = useTranslations('ideas');
  const formats = useFormats();
  return (
    <div className="idea-days" role="group" aria-label={t('day')}>
      {days.map(({ day, stops }) => (
        <button
          key={day}
          type="button"
          aria-label={`${formats.longDay(day)}, ${
            stops.length ? t('others', { count: stops.length }) : t('openDay')
          }`}
          onClick={(event) => onChoose(day, event.currentTarget)}
        >
          <small>{formats.weekday(day)}</small>
          <b className="t-num">{Number(day.slice(8))}</b>
          {/* A dot for each plan, so an open day can be seen. */}
          <i aria-hidden="true">{'·'.repeat(Math.min(stops.length, 4))}</i>
        </button>
      ))}
    </div>
  );
}
