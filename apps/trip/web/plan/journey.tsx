import { Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import type { CSSProperties } from 'react';
import { MINUTE } from '../app/clock';
import { useFormats } from '../app/format';
import { KindIcon } from '../app/kinds';
import { endsOf, kindOf, type Stop } from '../core/model';
import { localClock } from '../core/time';

const skies = ['night', 'dawn', 'day', 'dusk'] as const;
const skyAt = (hour: number) =>
  skies[hour < 5 || hour >= 20 ? 0 : hour < 9 ? 1 : hour < 17 ? 2 : 3]!;

/**
 * A flight or a train, from one place to another. The sky runs from the hour of leaving to the hour
 * of arriving, each in the time of its own place.
 */
export function Journey({
  stop,
  now,
  focus = false,
  onOpen,
}: {
  stop: Stop;
  now: number;
  /** It is on now or comes next, so it has the light and says how long it takes. */
  focus?: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const { payload } = stop.record;
  const { itineraryV1: details } = payload;
  const [from, to] = endsOf(payload);
  const start = formats.start(stop.record);
  const end = formats.end(stop.record);
  const hour = (instant: string, zone: string) => Number(localClock(instant, zone).slice(0, 2));
  const leaving = skyAt(hour(payload.start, details.timeZone));
  const arriving = payload.end
    ? skyAt(hour(payload.end, details.endTimeZone ?? details.timeZone))
    : leaving;
  const minutes = payload.end
    ? Math.round((Date.parse(payload.end) - Date.parse(payload.start)) / MINUTE)
    : 0;
  const kind = kindOf(details.kind);
  // Someone who typed a flight by hand did not say where its last clock stands.
  const isKnown = kind !== 'flight' || Boolean(details.endTimeZone);
  // Under way, the plane is where it really is. Before that it waits in the middle of its path.
  const gone = (now - Date.parse(payload.start)) / Math.max(1, minutes * MINUTE);
  const at = !minutes || gone < 0 ? 0.5 : Math.min(0.96, Math.max(0.04, gone));
  const on = gone >= 0;
  const left = Math.ceil((Date.parse((on && payload.end) || payload.start) - now) / MINUTE);
  const more = [
    details.number,
    to && details.place !== from && details.place,
    details.seat && t('seat', { seat: details.seat }),
  ].filter(Boolean);
  return (
    <button
      type="button"
      className="journey"
      data-from={leaving}
      data-to={arriving}
      onClick={onOpen}
    >
      {focus && (
        <span className="focus-now">
          <i aria-hidden="true" />
          {t(on ? 'nowOn' : 'upNext')}
          <span className="t-num">
            {t(on ? 'timeLeft' : 'startsIn', { duration: formats.duration(left) })}
          </span>
        </span>
      )}
      <span className="journey-way">
        <span>
          <b>{from}</b>
          <time className="t-num" dateTime={payload.start}>
            {payload.anytime ? t('anytime') : start}
          </time>
        </span>
        <span
          className="journey-arc"
          aria-hidden="true"
          data-kind={kind}
          style={{ '--way': `${at * 100}%` } as CSSProperties}
        >
          <svg viewBox="0 0 96 34">
            <path d="M3 30Q48-12 93 30" />
            <circle cx="3" cy="30" r="2.5" />
            <circle cx="93" cy="30" r="2.5" />
          </svg>
          <KindIcon kind={kind} />
          {minutes > 0 && isKnown && <small>{formats.duration(minutes)}</small>}
        </span>
        <span>
          <b>{to ?? details.place}</b>
          {end && (
            <time className="t-num" dateTime={payload.end}>
              {end}
              {stop.endDay && stop.endDay !== stop.day && <sup>+1</sup>}
            </time>
          )}
        </span>
      </span>
      {(more.length > 0 || details.status === 'booked') && (
        <span className="journey-more">
          <span>{more.join(' · ')}</span>
          {details.status === 'booked' && (
            <span className="status">
              <Icon name="check" />
              {t('booked')}
            </span>
          )}
        </span>
      )}
    </button>
  );
}
