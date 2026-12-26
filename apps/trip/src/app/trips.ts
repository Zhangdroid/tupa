import { useOwnLook } from '@tupa/account/react';
import { useSnapshot } from '@tupa/app-web/records';
import { useSharing } from '@tupa/app-web/share';
import { useMemo } from 'react';
import { wear } from '../core/actions';
import { type PersonRecord, readTrip, readTrips } from '../core/model';

/** Every trip of the person, their own and those they were invited to. */
export function useTrips() {
  const { records } = useSnapshot();
  const viewer = useSharing();
  return useMemo(() => readTrips(records, new Date(), viewer), [records, viewer]);
}

/**
 * Whether it is clear what trips there are. On a new device the first ones are still on their way,
 * and until then nobody can say that there are none.
 */
export function useTripsKnown() {
  const { ready, sync } = useSnapshot();
  return useTrips().length > 0 || (ready && sync !== 'syncing');
}

export function useTrip(id: string | undefined) {
  const { records } = useSnapshot();
  const viewer = useSharing();
  return useMemo(
    () => (id === undefined ? undefined : readTrip(records, id, new Date(), viewer)),
    [records, id, viewer],
  );
}

/**
 * What a trip should say about the person who uses the app: their name, and their face or photo.
 * A look that `known` has already gives way only to one that they chose themselves.
 */
export function useSelf() {
  const { me } = useSharing();
  const { name, photo, face, isChosen } = useOwnLook();
  return async (known?: PersonRecord) => {
    const dressed = known?.payload.emoji || known?.payload.assetId;
    const read = async () => (await fetch(photo!)).blob();
    const own = { ...(name ? { name } : {}), ...(me ? { member: me } : {}) };
    const file = photo ? await read().catch(() => undefined) : undefined;
    // A photo that could not be read follows when the app is open again.
    if ((dressed && !isChosen) || (photo && !file)) return { patch: own };
    const { patch, ...rest } = wear(known, { face, photo: file });
    return { patch: { ...own, ...patch }, ...rest };
  };
}
