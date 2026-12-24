import { useTranslations } from '@tupa/app-web/i18n';
import { distance, useSpots } from '@tupa/app-web/world';
import { useMemo } from 'react';
import { MINUTE, useNow } from '../app/clock';
import { useFormats } from '../app/format';
import type { Stop, TripView } from '../core/model';
import { cameFrom, onFoot } from '../core/pauses';
import { spotOf } from '../core/spots';

/** When to leave for a plan. Only if both places are known and near enough to walk. */
export function OnFoot({ trip, stop }: { trip: TripView; stop: Stop }) {
  const t = useTranslations('trip');
  const formats = useFormats();
  const now = useNow();
  const from = cameFrom(trip, stop);
  const wanted = useMemo(
    () => (from ? [from, stop].flatMap((one) => spotOf(one) ?? []) : []),
    [from, stop],
  );
  const found = useSpots(wanted, trip.destinations);
  if (!from) return null;
  const [a, b] = [from, stop].map(({ record: { id, payload } }) => {
    const { latitude, longitude } = payload.itineraryV1;
    return latitude !== undefined && longitude !== undefined
      ? { latitude, longitude }
      : found.get(id);
  });
  const minutes = a && b && onFoot(distance(a, b));
  if (!minutes) return null;
  const { start, itineraryV1 } = stop.record.payload;
  const leave = Date.parse(start) - minutes * MINUTE;
  return (
    <p className="on-foot t-num">
      {t(leave > now ? 'leaveBy' : 'onFoot', {
        time: formats.clock(new Date(leave).toISOString(), itineraryV1.timeZone),
        duration: formats.duration(minutes),
        title: from.record.payload.title,
      })}
    </p>
  );
}
