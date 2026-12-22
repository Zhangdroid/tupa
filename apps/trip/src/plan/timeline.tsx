import { Icon } from '@tupa/controls';
import type { ItineraryDetails } from '@tupa/schemas/trip';
import { useTranslations } from '@tupa/app-web/i18n';
import { MINUTE, useNow } from '../app/clock';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { mapLinks } from '../core/maps';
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
  near,
  onOpen,
}: {
  stops: readonly Stop[];
  day: string;
  timeZone: string;
  /** The destination, which makes the name of a place clear to a map. */
  near: string | undefined;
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
              <Row stop={stop} near={near} onOpen={() => onOpen(stop)} />
            )}
          </li>
        );
      })}
      {open.map((stop) => (
        <li key={stop.record.id} data-open>
          <Row stop={stop} near={near} onOpen={() => onOpen(stop)} />
        </li>
      ))}
    </ol>
  );
}

/** One plan. A tap opens it, and the button beside it leads there. */
function Row({ stop, near, onOpen }: { stop: Stop; near: string | undefined; onOpen: () => void }) {
  const t = useTranslations();
  const formats = useFormats();
  const { payload } = stop.record;
  const { kind, place, notes, status, latitude } = payload.itineraryV1;
  const start = payload.anytime ? t('trip.anytime') : formats.start(stop.record);
  const end = formats.end(stop.record);
  return (
    <div className="stop-row">
      <button type="button" className="stop" onClick={onOpen}>
        <span className="stop-mark">
          <KindIcon kind={kindOf(kind)} />
        </span>
        <span className="stop-text">
          <small className="stop-time t-num">
            {end && stop.endDay === stop.day ? `${start} – ${end}` : start}
            <Status of={status} />
          </small>
          <b>{payload.title}</b>
          {place && place !== payload.title && <small>{place}</small>}
          {notes && <em>{notes}</em>}
        </span>
      </button>
      {(place || latitude !== undefined) && (
        <a
          className="stop-go"
          href={mapLinks(stop.record, near).google}
          target="_blank"
          rel="noreferrer"
          aria-label={t('stop.directions', { title: payload.title })}
        >
          <Icon name="directions" />
        </a>
      )}
    </div>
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
