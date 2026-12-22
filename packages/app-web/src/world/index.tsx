import { useAccount } from '@tupa/account/react';
import type { TupaClient } from '@tupa/sdk';
import type {
  WorldCapabilities,
  WorldLandmark,
  WorldPhoto,
  WorldWeather,
} from '@tupa/schemas/world';
import { useEffect, useState } from 'react';
import { useLocale } from '../i18n';
import { countryName, loadCities, type Place } from './cities';

export type { WeatherCondition, WorldPhoto, WorldWeather } from '@tupa/schemas/world';
export { WorldCredits } from './credits';
export { Cities, countryName, loadCities, type Place } from './cities';

const known = new WeakMap<TupaClient, Promise<WorldCapabilities>>();
/** What the server can look up. Nothing while signed out, offline or on an older server. */
function capabilities(client: TupaClient) {
  let found = known.get(client);
  if (!found) {
    found = client.world();
    known.set(client, found);
    // Ask again next time.
    found.catch(() => known.delete(client));
  }
  return found;
}

/** The client of the person who is signed in. Samples have none, and look nothing up. */
function useClient() {
  const { account, state } = useAccount();
  return state.status === 'signed-in' ? account?.client : undefined;
}

/** Runs a lookup after a pause in typing and drops the answers that come too late. */
function useLookup<T>(key: string | undefined, look: () => Promise<T>, empty: T, wait = 0) {
  const [answer, setAnswer] = useState<{ key: string; value: T }>();
  useEffect(() => {
    if (!key) return;
    let current = true;
    const timer = setTimeout(() => {
      look().then(
        (value) => current && setAnswer({ key, value }),
        () => current && setAnswer({ key, value: empty }),
      );
    }, wait);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // The key says everything that `look` depends on.
  }, [key]);
  return { value: key ? answer?.value : undefined, busy: Boolean(key) && answer?.key !== key };
}

const near = (a: Place, b: Place) =>
  a.latitude !== undefined &&
  b.latitude !== undefined &&
  Math.abs(a.latitude - b.latitude) < 0.3 &&
  Math.abs(a.longitude! - b.longitude!) < 0.3;

/** Cities and countries, also without a connection, then what a map service adds. */
export function useDestinations(text: string) {
  const locale = useLocale();
  const client = useClient();
  const q = text.trim();
  const own = useLookup<Place[]>(
    q && `${locale}/${q}`,
    async () => (await loadCities()).search(q, locale),
    [],
  );
  const map = useLookup<Place[]>(
    client && q.length > 1 ? `${locale}/${q}` : undefined,
    async () => {
      if (!client || !(await capabilities(client)).places) return [];
      const [cities, found] = await Promise.all([
        loadCities(),
        client.places({ q, language: locale }),
      ]);
      return found.map((place) => {
        const city = cities.nearest(place.latitude, place.longitude, locale);
        return {
          ...place,
          country: city?.country,
          timeZone: city?.timeZone,
          currency: city?.currency,
        };
      });
    },
    [],
    260,
  );
  const first = own.value ?? [];
  const more = (map.value ?? []).filter((place) => !first.some((one) => near(one, place)));
  return { items: [...first, ...more].slice(0, 7), busy: own.busy && !first.length };
}

/** Hotels, restaurants and sights near a point. Empty when the server has no map service. */
export function usePlaces(text: string, around?: Place) {
  const locale = useLocale();
  const client = useClient();
  const q = text.trim();
  const { latitude, longitude } = around ?? {};
  const found = useLookup<Place[]>(
    client && q.length > 1 ? [locale, latitude, longitude, q].join('/') : undefined,
    async () =>
      client && (await capabilities(client)).places
        ? client.places({
            q,
            language: locale,
            ...(latitude !== undefined && longitude !== undefined ? { latitude, longitude } : {}),
          })
        : [],
    [],
    260,
  );
  return { items: (found.value ?? []).slice(0, 6), busy: found.busy };
}

/** Photo services know places best by their English name. */
async function photoQuery({ name, country, latitude, longitude }: Place) {
  const city =
    latitude !== undefined && longitude !== undefined
      ? (await loadCities()).nearest(latitude, longitude, 'en')
      : undefined;
  return { city: city?.name ?? name, country: country && countryName(country, 'en') };
}

/**
 * People tag photos with the name of the city alone. The country only helps when too few carry the
 * name, and costs a second search.
 */
async function searchPhotos(client: Pick<TupaClient, 'photos'>, place: Place) {
  const { city, country } = await photoQuery(place);
  const photos = await client.photos(city);
  return photos.length < 4 && country ? client.photos(`${city} ${country}`) : photos;
}

/** Photos of a place. Save the chosen one with the record, so that it is searched for only once. */
export function usePhotos(place: Place | undefined) {
  const client = useClient();
  const found = useLookup<WorldPhoto[]>(
    client && place?.name.trim()
      ? [place.name.trim(), place.country, place.latitude, place.longitude].join('/')
      : undefined,
    async () => (client && (await capabilities(client)).photos ? searchPhotos(client, place!) : []),
    [],
    200,
  );
  return {
    items: found.value ?? [],
    busy: found.busy,
    /** Tells the source of the photo that someone kept it. */
    use: (photo: WorldPhoto) => void client?.usePhoto(photo.id).catch(() => {}),
  };
}

/** Answers for this page only, so that nothing about a trip stays behind after signing out. */
const landmarks = new WeakMap<TupaClient, Map<string, Promise<WorldLandmark | null>>>();

/** What a sight looks like and a few lines about it. Undefined until it is known, or when nothing is. */
export function useLandmark(
  sight:
    | { name: string; latitude?: number | undefined; longitude?: number | undefined }
    | undefined,
) {
  const client = useClient();
  const locale = useLocale();
  const { name, latitude, longitude } = sight ?? {};
  const found = useLookup<WorldLandmark | null>(
    client && name && latitude !== undefined && longitude !== undefined
      ? [locale, latitude, longitude, name].join('/')
      : undefined,
    async () => {
      if (!client || !(await capabilities(client)).landmarks) return null;
      const known = landmarks.get(client) ?? new Map<string, Promise<WorldLandmark | null>>();
      landmarks.set(client, known);
      const key = [locale, latitude, longitude, name].join('/');
      let answer = known.get(key);
      if (!answer) {
        answer = client.landmark({
          name: name!,
          latitude: latitude!,
          longitude: longitude!,
          language: locale,
        });
        known.set(key, answer);
        answer.catch(() => known.delete(key));
      }
      return answer;
    },
    null,
  );
  return found.value ?? undefined;
}

const HALF_HOUR = 30 * 60_000;
/** Survives moving between pages, so that going back does not bring the weather in again. */
const lastWeather = new Map<string, { value: WorldWeather; at: number }>();

/** The weather now and in the coming days, or nothing. It never holds up a page. */
export function useWeather(place: Place | undefined) {
  const client = useClient();
  const { latitude, longitude } = place ?? {};
  const here =
    client && latitude !== undefined && longitude !== undefined
      ? `${latitude},${longitude}`
      : undefined;
  const [, show] = useState(0);
  useEffect(() => {
    if (!client || !here) return;
    let current = true;
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - (lastWeather.get(here)?.at ?? 0) < HALF_HOUR) return;
      try {
        if (!(await capabilities(client)).weather) return;
        const value = await client.weather(latitude!, longitude!);
        lastWeather.set(here, { value, at: Date.now() });
        if (current) show((n) => n + 1);
      } catch {
        // The page is complete without it.
      }
    };
    void look();
    const timer = setInterval(look, HALF_HOUR);
    document.addEventListener('visibilitychange', look);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [client, here, latitude, longitude]);
  const known = here ? lastWeather.get(here) : undefined;
  // What the sky did hours ago says nothing about now.
  return known && Date.now() - known.at < 3 * HALF_HOUR ? known.value : undefined;
}
