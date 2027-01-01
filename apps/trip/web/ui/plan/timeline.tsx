import { Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { MINUTE, useNow } from '../clock';
import { useFormats } from '../format';
import { freeEvening, pauses } from '../../core/pauses';
import { mapLinks } from '../../core/maps';
import { kindOf, type Stop, type TripView } from '../../core/model';
import { localClock, today } from '../../core/time';
import { Journey } from './journey';
import { papersOf } from '../../core/papers';
import { useOpenPaper } from '../forms/papers';
import { useForms } from '../forms/sheets';
import { OnFoot } from './on-foot';
import { SightPhoto, StopMark } from './sight';

/** Lines stand at one distance, like on a board. Only free time and the present take more room. */
const [NEAR, FREE] = [14, 44];

const isJourney = (stop: Stop) =>
  ['flight', 'train'].includes(kindOf(stop.record.payload.itineraryV1.kind));

export function Timeline({
  stops,
  day,
  trip,
  focus,
  onOpen,
  onFill,
  last = false,
}: {
  stops: readonly Stop[];
  day: string;
  trip: TripView;
  /** What is on now, or comes next today. It gets the room of a card, and the rest stays a line. */
  focus: Stop | undefined;
  onOpen: (stop: Stop) => void;
  /** Someone wants to use a free stretch that begins at this time, such as '14:00'. Without it, free time is not offered. */
  onFill?: ((time: string) => void) | undefined;
  /** The day someone goes home. Its evening is not offered. */
  last?: boolean | undefined;
}) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const now = useNow();
  const { timeZone } = trip;
  const isToday = day === today(timeZone, new Date(now));

  const timed = stops.filter((stop) => !stop.record.payload.anytime);
  const open = stops.filter((stop) => stop.record.payload.anytime);
  const startOf = (stop: Stop) => Date.parse(stop.record.payload.start);
  const endOf = (stop: Stop) => Date.parse(stop.record.payload.end ?? stop.record.payload.start);
  /** The current time is drawn above the first plan that has not begun. */
  const nowBefore = isToday ? timed.findIndex((stop) => startOf(stop) > now) : -1;

  const isOver = (stop: Stop) => isToday && startOf(stop) <= now && endOf(stop) < now;
  /** What today has behind it folds up, so that the next plan is in sight. One line is no burden. */
  const begun = timed.findIndex((stop) => !isOver(stop));
  const over = begun < 0 ? timed.length : begun;
  const done = over > 1 ? over : 0;

  const between = pauses(timed);
  const plans = timed.map((stop, index) => {
    const { record } = stop;
    const pause = between[index];
    const free = pause?.free ?? 0;
    const during = isToday && startOf(stop) <= now && now < endOf(stop);
    const past = isOver(stop);
    const offers = onFill && free >= 90 && !past && !during;
    const clash = !past && !during && pause?.clash;
    return (
      <li
        key={record.id}
        id={`plan-${record.id}`}
        data-past={past || undefined}
        data-during={during || undefined}
      >
        {(pause || nowBefore === index) && (
          <div
            className="timeline-gap"
            style={{ height: nowBefore === index || offers ? FREE : clash ? 'auto' : NEAR }}
          >
            {nowBefore === index ? (
              <span className="timeline-now">
                {formats.clock(new Date(now).toISOString(), timeZone)}
              </span>
            ) : clash ? (
              <span className="timeline-clash">
                {t('overlap', { title: clash.record.payload.title })}
              </span>
            ) : (
              offers && (
                <button
                  type="button"
                  aria-label={t('fillGap', { duration: formats.duration(free) })}
                  onClick={() => onFill(localClock(new Date(pause!.from).toISOString(), timeZone))}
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
          <Focus stop={stop} now={now} trip={trip} onOpen={() => onOpen(stop)} />
        ) : (
          <Row
            stop={stop}
            papers={papersOf(trip, stop.record.id).length}
            short={past}
            onOpen={() => onOpen(stop)}
          />
        )}
      </li>
    );
  });
  const evening = onFill && !last ? freeEvening(timed, day, timeZone, now) : undefined;
  return (
    <ol className="timeline">
      {done > 0 && (
        <li>
          <details className="timeline-done">
            <summary>
              <Icon name="check" />
              {t('done', { count: done })}
              <Icon name="down" />
            </summary>
            <ol className="timeline">{plans.slice(0, done)}</ol>
          </details>
        </li>
      )}
      {plans.slice(done)}
      {evening && (
        <li>
          <div className="timeline-gap" data-end style={{ height: FREE }}>
            <button type="button" aria-label={t('fillEvening')} onClick={() => onFill!(evening)}>
              {t('evening')}
              <Icon name="plus" />
            </button>
          </div>
        </li>
      )}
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
  const [before, time, after] = clockParts(formats.start(stop.record));
  return (
    <span className="stop-time t-num">
      {before && <small>{before} </small>}
      <b>{time}</b>
      {after && <small> {after}</small>}
    </span>
  );
}

/**
 * The half of the day is small print on the same line: 6:30 PM. Chinese and Korean write it first,
 * and Chinese without a space.
 */
function clockParts(text: string) {
  const [, before = '', time = text, after = ''] =
    /^(.*?)(\d{1,2}(?:[:.]\d{2})?)(.*)$/u.exec(text) ?? [];
  return [before.trim(), time, after.trim()] as const;
}

/** How much room a day keeps for its times, so that everything in it stands in the same columns. */
export function halfOf(clock: (instant: string, timeZone: string) => string) {
  const [before, , after] = clockParts(clock('2000-01-01T22:00Z', 'UTC'));
  const half = before || after;
  return half && (half === 'PM' ? 'short' : 'long');
}

/** One plan in one line. What else there is to know is one tap away. */
function Row({
  stop,
  papers = 0,
  short = false,
  onOpen,
}: {
  stop: Stop;
  /** How many tickets it has. */
  papers?: number;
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
        {!short && (about.length > 0 || papers > 0 || (status && status !== 'planned')) && (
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
            {papers > 0 && (
              <span className="status">
                <Icon name="ticket" />
                {t('paper.title')}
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
  trip,
  onOpen,
}: {
  stop: Stop;
  now: number;
  trip: TripView;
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
  const papers = papersOf(trip, stop.record.id);
  const openPaper = useOpenPaper(trip, useForms());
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
      {!on && <OnFoot trip={trip} stop={stop} />}
      <div className="focus-do">
        {(place || latitude !== undefined) && (
          <a
            className="focus-go"
            href={mapLinks(stop.record, trip.destinations[0]?.name).google}
            target="_blank"
            rel="noreferrer"
            aria-label={t('stop.directions', { title: payload.title })}
          >
            <Icon name="directions" />
            {t('trip.route')}
          </a>
        )}
        {papers[0] && (
          <button
            type="button"
            className="focus-go"
            // Several are listed with the plan.
            onClick={() => (papers.length > 1 ? onOpen() : void openPaper(papers[0]!))}
          >
            <Icon name="ticket" />
            {t('paper.show')}
          </button>
        )}
      </div>
    </div>
  );
}
