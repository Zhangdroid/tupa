import { useSmall, type Shot } from '@tupa/app-web/photo/small';
export { TripPicture } from '@tupa/app-web/photo/trip';
import { Icon } from '@tupa/controls';
import type { Thing } from '../core/things';

/** The file of a record that is a picture. */
export const shotOf = ({ kind, zoneId, record: { payload } }: Thing): Shot | undefined =>
  (kind === 'photo' || kind === 'video') && typeof payload.assetId === 'string'
    ? { zoneId, assetId: payload.assetId, isFilm: kind === 'video' }
    : undefined;

export function SmallPicture({ shot }: { shot: Shot }) {
  const small = useSmall(shot);
  if (small) return <img src={small.url} alt="" />;
  return small === null ? <Icon name={shot.isFilm ? 'film' : 'photo'} /> : null;
}
