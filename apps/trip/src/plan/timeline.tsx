import { Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { MINUTE, useNow } from '../app/clock';
import { useFormats } from '../app/format';
import { mapLinks } from '../core/maps';
import { kindOf, type Stop } from '../core/model';
import { localClock, today } from '../core/time';
import { Journey } from './journey';
import { SightPhoto, StopMark } from './sight';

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
  focus,
  onOpen,
  onFill,
}: {
  stops: readonly Stop[];
  day: string;
  timeZone: string;
  /** The destination, which makes the name of a place clear to a map. */
  near: string | undefined;
  /** What is on now, or comes next today. It gets the room of a card, and the rest stays a line. */
  focus: Stop | undefined;
  onOpen: (stop: Stop) => void;
  /** Someone wants to use a free stretch that begins at this time, such as '14:00'. */
  onFill: (time: string) => void;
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
        const previous = timed[index - 1];
        const free = previous ? Math.round((startOf(stop) - endOf(previous)) / MINUTE) : 0;
        const during = isToday && startOf(stop) <= now && now < endOf(stop);
        const past = isToday && endOf(stop) < now && !during;
        return (
          <li
            key={record.id}
            id={`plan-${record.id}`}
            data-past={past || undefined}
            data-during={during || undefined}
          >
            {(previous || nowBefore === index) && (
              <div
                className="timeline-gap"
                style={{
                  height: Math.max(
                    roomFor(free),
                    nowBefore === index ? 34 : free >= 90 && !past && !during ? 32 : 0,
                  ),
                }}
              >
                {nowBefore === index ? (
                  <span className="timeline-now">
                    {formats.clock(new Date(now).toISOString(), timeZone)}
                  </span>
                ) : (
                  free >= 90 &&
                  !past &&
                  !during && (
                    <button
                      type="button"
                      aria-label={t('fillGap', { duration: formats.duration(free) })}
                      onClick={() =>
                        onFill(localClock(new Date(endOf(previous!)).toISOString(), timeZone))
                      }
                    >
                      {t('gap', { duration: formats.duration(free) })}
                      <Icon name="plus" />
                    </button>
                  )
                )}
              </div>
            )}
            {isJourney(stop) ? (
              <Journey
                stop={stop}
                now={now}
                focus={stop.record.id === focus?.record.id}
                onOpen={() => onOpen(stop)}
              />
            ) : stop.record.id === focus?.record.id ? (
              <Focus stop={stop} now={now} near={near} onOpen={() => onOpen(stop)} />
            ) : (
              <Row stop={stop} short={past} onOpen={() => onOpen(stop)} />
            )}
          </li>
        );
      })}
      {open.map((stop) => (
        <li key={stop.record.id} id={`plan-${stop.record.id}`} data-open>
          <Row stop={stop} onOpen={() => onOpen(stop)} />
        </li>
      ))}
    </ol>
  );
}

/** The time stands in a column of its own, so a day reads like the board of a station. */
function Clock({ stop }: { stop: Stop }) {
  const t = useTranslations('trip');
  const formats = useFormats();
  if (stop.record.payload.anytime) return <span className="stop-time">{t('anytime')}</span>;
  // The half of the day is small print: 6:30, and AM below it.
  const [time, half] = formats.start(stop.record).split(/\s/u);
  return (
    <span className="stop-time t-num">
      <b>{time}</b>
      {half && ` ${half}`}
    </span>
  );
}

/** One plan in one line. What else there is to know is one tap away. */
function Row({
  stop,
  short = false,
  onOpen,
}: {
  stop: Stop;
  /** It is over, so the name is enough. */
  short?: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const { payload } = stop.record;
  const { place, status } = payload.itineraryV1;
  const minutes =
    payload.end && stop.endDay === stop.day
      ? (Date.parse(payload.end) - Date.parse(payload.start)) / MINUTE
      : 0;
  const about = [
    place !== payload.title && place,
    minutes > 0 && !payload.anytime && formats.duration(Math.round(minutes)),
  ].filter(Boolean);
  return (
    <button type="button" className="stop" onClick={onOpen}>
      <Clock stop={stop} />
      <StopMark stop={stop} />
      <span className="stop-text">
        <b>{payload.title}</b>
        {!short && (about.length > 0 || (status && status !== 'planned')) && (
          <small>
            {about.map((fact) => (
              <span key={String(fact)}>{fact}</span>
            ))}
            {status && status !== 'planned' && (
              <span className="status" data-status={status}>
                {status === 'booked' && <Icon name="check" />}
                {t(`status.${status}`)}
              </span>
            )}
          </small>
        )}
      </span>
    </button>
  );
}

/** The plan that matters now: how long it still lasts or takes to begin, and the way there. */
function Focus({
  stop,
  now,
  near,
  onOpen,
}: {
  stop: Stop;
  now: number;
  /** The destination, which makes the name of a place clear to a map. */
  near: string | undefined;
  onOpen: () => void;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const { payload } = stop.record;
  const { place, notes, latitude } = payload.itineraryV1;
  const start = Date.parse(payload.start);
  const end = Date.parse(payload.end ?? payload.start);
  const on = start <= now;
  const minutes = Math.ceil(((on ? end : start) - now) / MINUTE);
  const until = formats.end(stop.record);
  return (
    <div className="focus" data-on={on || undefined}>
      <button type="button" onClick={onOpen}>
        <SightPhoto stop={stop} />
        <span className="focus-now">
          <i aria-hidden="true" />
          {t(on ? 'trip.nowOn' : 'trip.upNext')}
          <span className="t-num">
            {t(on ? 'trip.timeLeft' : 'trip.startsIn', { duration: formats.duration(minutes) })}
          </span>
        </span>
        <b>{payload.title}</b>
        <small>
          <span className="t-num">
            {[formats.start(stop.record), stop.endDay === stop.day && until]
              .filter(Boolean)
              .join(' – ')}
          </span>
          {place && place !== payload.title && <span>{place}</span>}
        </small>
        {notes && <em>{notes}</em>}
      </button>
      {on && (
        <span className="focus-bar" aria-hidden="true">
          <i style={{ scale: `${Math.min(1, (now - start) / Math.max(1, end - start))} 1` }} />
        </span>
      )}
      {(place || latitude !== undefined) && (
        <a
          className="focus-go"
          href={mapLinks(stop.record, near).google}
          target="_blank"
          rel="noreferrer"
          aria-label={t('stop.directions', { title: payload.title })}
        >
          <Icon name="directions" />
          {t('trip.route')}
        </a>
      )}
    </div>
  );
}
