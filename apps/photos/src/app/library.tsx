import { useLocale } from '@tupa/app-web/i18n';
import { useFirstRead, useSnapshot } from '@tupa/app-web/records';
import { useUploads } from '@tupa/app-web/uploads';
import { countryName, distance, loadCities, type Cities } from '@tupa/app-web/world';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readAlbums, type Album } from '../core/albums';
import { readPhotos, readTrips, type Photo, type Trip } from '../core/model';

export interface Library {
  photos: readonly Photo[];
  trips: readonly Trip[];
  albums: readonly Album[];
  /** False on a new device until the first sync. Until then nobody can say that there are none. */
  known: boolean;
  /** What was added in this visit. */
  fresh: ReadonlySet<string>;
  /** The city where a photo was taken, or its country far from any city. Nothing until it is known. */
  placeOf: (photo: Photo) => string | undefined;
}
const Context = createContext<Library | null>(null);
export const useLibrary = () => use(Context)!;

/** Farther from a city than this, in kilometers, only the country says where it was. */
const near = 60;

/** Names the places on this device, so no server hears where the photos were taken. */
function usePlaces(wanted: boolean) {
  const locale = useLocale();
  const [cities, setCities] = useState<Cities>();
  useEffect(() => {
    if (!wanted || cities) return;
    // Without the list the page only says less.
    loadCities().then(setCities, () => {});
  }, [wanted, cities]);
  return useMemo(() => {
    const known = new Map<string, string | undefined>();
    return ({ place }: Photo) => {
      if (!place || !cities) return undefined;
      const { latitude, longitude } = place;
      // Photos of one street share an answer.
      const key = `${latitude.toFixed(2)}/${longitude.toFixed(2)}`;
      if (known.has(key)) return known.get(key);
      const city = cities.around(latitude, longitude, locale);
      const away =
        city && distance(place, { latitude: city.latitude!, longitude: city.longitude! });
      const name =
        away === undefined
          ? undefined
          : away < near
            ? city!.name
            : away < near * 10 && city!.country
              ? countryName(city!.country, locale)
              : undefined;
      known.set(key, name);
      return name;
    };
  }, [cities, locale]);
}

/** Photos added among the samples, which have no queue. */
const Added = createContext<(ids: readonly string[]) => void>(() => {});
export const useAdded = () => use(Added);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const snapshot = useSnapshot();
  const { records } = snapshot;
  const { uploads } = useUploads();
  const [own, setOwn] = useState<readonly string[]>([]);
  const photos = useMemo(() => readPhotos(records), [records]);
  const trips = useMemo(() => readTrips(records), [records]);
  const albums = useMemo(() => readAlbums(records, photos), [records, photos]);
  // A round ends before its photos have come back from the server, and the next one begins empty.
  const [seen, setSeen] = useState<readonly string[]>([]);
  useEffect(() => {
    if (uploads.fresh.length) setSeen((all) => [...new Set([...all, ...uploads.fresh])]);
  }, [uploads.fresh]);
  const fresh = useMemo(() => new Set([...seen, ...own]), [seen, own]);
  const placeOf = usePlaces(photos.some(({ place }) => place));
  const known = useFirstRead(snapshot, photos.length > 0);
  const value = useMemo(
    () => ({ photos, trips, albums, known, fresh, placeOf }),
    [photos, trips, albums, known, fresh, placeOf],
  );
  return (
    <Added value={(ids) => setOwn((all) => [...all, ...ids])}>
      <Context value={value}>{children}</Context>
    </Added>
  );
}
