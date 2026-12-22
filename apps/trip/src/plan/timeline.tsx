import { Icon } from '@tupa/controls';
import type { ItineraryDetails } from '@tupa/schemas/trip';
import { useTranslations } from '@tupa/app-web/i18n';
import { MINUTE, useNow } from '../app/clock';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { kindOf, type Stop } from '../core/model';
import { today } from '../core/time';
import { Journey } from './journey';

/**
 * A free hour takes up visible room, so the rhythm of a day can be read without reading the times.
 * The scale flattens out: a free afternoon should feel open without needing a long scroll.
 */
const roomFor = (minutes: number) => Math.round(8 + 7 * Math.log2(1 + Math.max(0, minutes) / 30));

const isJourney = (stop: Stop) =>
  ['flight', 'train'].includes(kindOf(stop.record.payload.itineraryV1.kind));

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
    <ol className="timeline">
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
              <div
                className="timeline-gap"
                style={{
                  height: Math.max(roomFor(free), nowBefore === index ? 34 : free >= 90 ? 32 : 0),
                }}
              >
                {nowBefore === index ? (
                  <span className="timeline-now">
                    {formats.clock(new Date(now).toISOString(), timeZone)}
                  </span>
                ) : (
                  free >= 90 && <span>{t('gap', { duration: formats.duration(free) })}</span>
                )}
              </div>
            )}
            {isJourney(stop) ? (
              <Journey stop={stop} onOpen={() => onOpen(stop)} />
            ) : (
              <button type="button" className="stop" onClick={() => onOpen(stop)}>
                <span className="stop-mark">
                  <KindIcon kind={kindOf(payload.itineraryV1.kind)} />
                </span>
                <span className="stop-text">
                  <small className="stop-time t-num">
                    {end && stop.endDay === stop.day
                      ? `${formats.start(record)} – ${end}`
                      : formats.start(record)}
                    <Status of={payload.itineraryV1.status} />
                  </small>
                  <b>{payload.title}</b>
                  {payload.itineraryV1.place && payload.itineraryV1.place !== payload.title && (
                    <small>{payload.itineraryV1.place}</small>
                  )}
                  {payload.itineraryV1.notes && <em>{payload.itineraryV1.notes}</em>}
                </span>
              </button>
            )}
          </li>
        );
      })}
      {open.map((stop) => (
        <li key={stop.record.id} data-open>
          <button type="button" className="stop" onClick={() => onOpen(stop)}>
            <span className="stop-mark">
              <KindIcon kind={kindOf(stop.record.payload.itineraryV1.kind)} />
            </span>
            <span className="stop-text">
              <small className="stop-time">{t('anytime')}</small>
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
