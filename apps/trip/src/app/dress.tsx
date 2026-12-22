import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { useSession } from '@tupa/app-web/session';
import { usePhotos } from '@tupa/app-web/world';
import { useEffect, useMemo } from 'react';
import { widest, withPhoto } from '../core/photos';
import { guessPlace } from '../core/places';
import { readTrips } from '../core/model';

/**
 * A trip that did not come from the form, such as one an assistant wrote, has neither a photo nor a
 * drawing. The first time it shows up here it gets both, once and for good.
 */
export function Dress() {
  const { demo } = useSession();
  const store = useRecords();
  const { records } = useSnapshot();
  const bare = useMemo(
    () =>
      demo
        ? undefined
        : readTrips(records).find(
            ({ record: { payload }, destinations }) =>
              !payload.scene && !payload.photo && destinations.length > 0,
          ),
    [demo, records],
  );
  const { items, use } = usePhotos(bare?.destinations[0]);
  const photo = widest(items);
  useEffect(() => {
    if (!bare || !photo) return;
    const scene = guessPlace(bare.destinations[0]!.name)?.scene ?? 'arch';
    void store.write(bare.zoneId, [
      { kind: 'update', id: bare.record.id, patch: withPhoto(photo, scene) },
    ]);
    use(photo);
    // One trip gets one photo, also when the answer arrives twice.
  }, [bare?.record.id, photo?.id]);
  return null;
}
