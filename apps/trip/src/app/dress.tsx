import { latestLook, useAccount, useOwnLook } from '@tupa/account/react';
import { useRecords } from '@tupa/app-web/records';
import { useSession } from '@tupa/app-web/session';
import { usePhotos } from '@tupa/app-web/world';
import { useEffect, useMemo, useState } from 'react';
import { wear } from '../core/actions';
import { isBehind, wears } from '../core/model';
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

const place = 'tupa.trip.looks';
/** Which look each person of a trip last took over from their account, by the ID of their record. */
const seen = {
  read(): Record<string, string> {
    try {
      return JSON.parse(localStorage.getItem(place) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  },
  add(ids: readonly string[], look: string) {
    try {
      const more = Object.fromEntries(ids.map((id) => [id, look]));
      localStorage.setItem(place, JSON.stringify({ ...this.read(), ...more }));
    } catch {
      // Private browsing can refuse storage. The look is then compared again next time.
    }
  },
};

/**
 * Someone who changes the face or photo of their account looks like that in every trip too, one trip
 * after the other. Only their own devices write it, so nobody else has to look their account up.
 */
export function FollowLook() {
  const { account, state } = useAccount();
  const store = useRecords();
  const trips = useTrips();
  const look = useOwnLook();
  const user = state.status === 'signed-in' && !state.offline ? state.user.id : undefined;
  const mine = useMemo(
    () =>
      trips.flatMap(({ me, readOnly }) =>
        user && me?.payload.member === user && !readOnly ? [me] : [],
      ),
    [user, trips],
  );
  const known = seen.read();
  const behind = mine.find((me) => isBehind(me, look, known[me.id]));
  useEffect(() => {
    const now = seen.read();
    const same = mine.filter((me) => now[me.id] !== look.id && wears(me, look));
    if (same.length)
      seen.add(
        same.map(({ id }) => id),
        look.id,
      );
  }, [mine, look.id]);
  useEffect(() => {
    if (!behind) return;
    let current = true;
    const follow = async () => {
      const latest = await latestLook(account!);
      if (!current || !latest || !isBehind(behind, latest, seen.read()[behind.id])) return;
      await store.write(behind.zoneId, [
        { kind: 'update', id: behind.id, ...wear(behind, latest) },
      ]);
    };
    // Without a connection it waits for the next one.
    follow().catch(() => {});
    return () => {
      current = false;
    };
  }, [behind?.id, look.id]);
  return null;
}
