import { useTranslations } from '@tupa/app-web/i18n';
import { distance, useSpots } from '@tupa/app-web/world';
import { useMemo } from 'react';
import { MINUTE, useNow } from '../clock';
import { useFormats } from '../format';
import { kindOf, type Stop, type TripView } from '../../core/model';
import { cameFrom, onFoot } from '../../core/pauses';
import { spotOf } from '../../core/spots';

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
  // Nobody can leave before the plan before is over.
  const { end, itineraryV1: before } = from.record.payload;
  const ends = end && kindOf(before.kind) !== 'stay' ? Date.parse(end) : 0;
  const tight = ends > Math.max(leave, now);
  // It begins soon, and the time to leave for it is over.
  const late = !tight && leave <= now && now < Date.parse(start);
  const time = tight ? ends : late ? now + minutes * MINUTE : leave;
  return (
    <p className="on-foot t-num">
      {t(tight ? 'tightWalk' : late ? 'lateWalk' : leave > now ? 'leaveBy' : 'onFoot', {
        time: formats.clock(new Date(time).toISOString(), itineraryV1.timeZone),
        duration: formats.duration(minutes),
        title: from.record.payload.title,
      })}
    </p>
  );
}
