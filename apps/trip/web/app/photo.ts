import { useOwnPhoto, type AnyPhoto } from '@tupa/app-web/photo';
import type { TripRecord } from '../core/model';

/** The picture behind a trip: the person's own, or the one that was found for it. */
export function useTripPhoto(record: TripRecord | undefined): AnyPhoto | undefined {
  const { assetId, cover, photo } = record?.payload ?? {};
  return useOwnPhoto(record?.zoneId, assetId, cover) ?? photo;
}
