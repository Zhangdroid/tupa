import type { WorldPhoto } from '@tupa/schemas/world';
import { useState } from 'react';
import { coverOf, sceneOf } from '../scene';
import { photoAddress } from './credit';
import { useOriginal, useSmall } from '../../core/photos/small';

/** What a picture of a trip is made from. */
export interface PicturedTrip {
  zoneId: string;
  scene?: string | undefined;
  /** The picture from a photo service. An own one is in `assetId`. */
  photo?: WorldPhoto | undefined;
  assetId?: string | undefined;
  /** Stands in while an own picture loads. */
  color?: string | undefined;
}

/** A trip as its photo, or as a still picture of its scene. */
export function TripPicture({ trip, large = false }: { trip: PicturedTrip; large?: boolean }) {
  const own = trip.assetId ? { zoneId: trip.zoneId, assetId: trip.assetId } : undefined;
  const small = useSmall(own);
  const original = useOriginal(large ? own : undefined);
  const [failed, setFailed] = useState(false);
  const found = trip.photo && !failed ? photoAddress(trip.photo, large ? 1600 : 640) : undefined;
  const address = original ?? small?.url ?? (own && small !== null ? undefined : found);
  if (own && !address && small !== null) return <i style={{ background: trip.color }} />;
  return (
    <img
      src={address ?? coverOf(sceneOf(trip.scene), 'wide')}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
