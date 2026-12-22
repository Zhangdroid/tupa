import { Icon } from '@tupa/controls';
import type { ItineraryDetails } from '@tupa/schemas/trip';
import { useTranslations } from '@tupa/app-web/i18n';
import { MINUTE, useNow } from '../app/clock';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { kindOf, type Stop } from '../core/model';
import { today } from '../core/time';

/**
 * A free hour takes up visible room, so the rhythm of a day can be read without reading the times.
 * The scale flattens out: a free afternoon should feel open without needing a long scroll.
 */
const roomFor = (minutes: number) => Math.round(10 + 11 * Math.log2(1 + Math.max(0, minutes) / 15));

export function Timeline({
  stops,
  day,
  timeZone,
  onOpen,
}: {
  stops: readonly Stop[];
  day: string;
  timeZone: string;
  onOpen: (stop: Stop) => void;
}) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const now = useNow();
  const isToday = day === today(timeZone, new Date(now));

  const timed = stops.filter((stop) => !stop.record.payload.anytime);
  const open = stops.filter((stop) => stop.record.payload.anytime);
  const startOf = (stop: Stop) => Date.parse(stop.record.payload.start);
  const endOf = (stop: Stop) => Date.parse(stop.record.payload.end ?? stop.record.payload.start);
  /** The current time is drawn above the first plan that has not begun. */
  const nowBefore = isToday ? timed.findIndex((stop) => startOf(stop) > now) : -1;

  return (
    <ol className="timeline" data-wide={formats.halfDays || undefined}>
      {timed.map((stop, index) => {
        const { record } = stop;
        const { payload } = record;
        const previous = timed[index - 1];
        const free = previous ? Math.round((startOf(stop) - endOf(previous)) / MINUTE) : 0;
        const end = formats.end(record);
        const during = isToday && startOf(stop) <= now && now < endOf(stop);
        const past = isToday && endOf(stop) < now && !during;
        return (
          <li key={record.id} data-past={past || undefined} data-during={during || undefined}>
            {(previous || nowBefore === index) && (
              <div className="timeline-gap" style={{ height: roomFor(free) }}>
                {nowBefore === index ? (
                  <span className="timeline-now">
                    {formats.clock(new Date(now).toISOString(), timeZone)}
                  </span>
                ) : (
                  free >= 90 && <span>{t('gap', { duration: formats.duration(free) })}</span>
                )}
              </div>
            )}
            <button type="button" className="stop" onClick={() => onOpen(stop)}>
              <time className="t-num" dateTime={payload.start}>
                {formats.start(record)}
              </time>
              <span className="stop-mark">
                <KindIcon kind={kindOf(payload.itineraryV1.kind)} />
              </span>
              <span className="stop-text">
                <b>{payload.title}</b>
                <small>
                  {[
                    payload.itineraryV1.number,
                    payload.itineraryV1.place,
                    end &&
                      (stop.endDay && stop.endDay !== stop.day
                        ? t('nextDay', { time: end })
                        : t('until', { time: end })),
                  ]
                    .filter(Boolean)
                    .join('　')}
                </small>
                <Status of={payload.itineraryV1.status} />
                {payload.itineraryV1.notes && <em>{payload.itineraryV1.notes}</em>}
              </span>
            </button>
          </li>
        );
      })}
      {open.map((stop) => (
        <li key={stop.record.id} data-open>
          <button type="button" className="stop" onClick={() => onOpen(stop)}>
            <time>{t('anytime')}</time>
            <span className="stop-mark">
              <KindIcon kind={kindOf(stop.record.payload.itineraryV1.kind)} />
            </span>
            <span className="stop-text">
              <b>{stop.record.payload.title}</b>
              <small>{stop.record.payload.itineraryV1.place}</small>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Only what differs from a plain plan is worth a word. */
function Status({ of }: { of: ItineraryDetails['status'] }) {
  const t = useTranslations('status');
  if (!of || of === 'planned') return null;
  return (
    <span className="status" data-status={of}>
      {of === 'booked' && <Icon name="check" />}
      {t(of)}
    </span>
  );
}
