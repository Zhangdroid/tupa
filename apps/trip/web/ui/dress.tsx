import { useLookSaved } from '@tupa/account/react';
import { useRecords } from '@tupa/app-web/records';
import { useSession } from '@tupa/app-web/session';
import { usePhotos } from '@tupa/app-web/world';
import { useEffect, useMemo, useState } from 'react';
import { widest, withPhoto } from '../core/photos';
import { guessPlace } from '../core/places';
import { useTrips } from './trips';

/**
 * A trip can come without a photo: an assistant wrote it, or the photos did not answer in time. It
 * gets one as soon as there is one, unless the person chose the drawing.
 */
export function Dress() {
  const { demo } = useSession();
  const store = useRecords();
  // The server brings a new look of the person into the trips. This shows it at once.
  useLookSaved(() => void store.sync());
  const trips = useTrips();
  /** Trips whose photo search came back empty. They wait until the app opens again. */
  const [tried, setTried] = useState<readonly string[]>([]);
  const bare = useMemo(
    () =>
      demo
        ? undefined
        : trips.find(
            ({ record: { id, payload }, destinations, readOnly }) =>
              !readOnly &&
              !tried.includes(id) &&
              !payload.photo &&
              !payload.assetId &&
              !payload.drawn &&
              destinations.length > 0,
          ),
    [demo, trips, tried],
  );
  const { items, busy, use } = usePhotos(bare?.destinations[0]);
  const photo = widest(items);
  useEffect(() => {
    if (!bare || !photo) return;
    const { scene: known } = bare.record.payload;
    const scene = known ?? guessPlace(bare.destinations[0]!.name)?.scene ?? 'arch';
    void store.write(bare.zoneId, [
      { kind: 'update', id: bare.record.id, patch: withPhoto(photo, scene) },
    ]);
    use(photo);
    // One trip gets one photo, also when the answer arrives twice.
  }, [bare?.record.id, photo?.id]);
  useEffect(() => {
    if (bare && !busy && !photo) setTried((ids) => [...ids, bare.record.id]);
  }, [bare?.record.id, busy, photo?.id]);
  return null;
}
