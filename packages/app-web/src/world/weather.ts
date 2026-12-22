import type { TupaClient } from '@tupa/sdk';
import type { WorldWeather, WorldWeatherDays } from '@tupa/schemas/world';
import { useEffect, useState } from 'react';
import { useLocale } from '../i18n';
import { loadCities, type Place } from './cities';
import { capabilities, useClient } from './client';

const MINUTE = 60_000;
const HALF_HOUR = 30 * MINUTE;
const DAY = 86_400_000;
/** What the server answers for one question. */
const MOST_DAYS = 60;
/** The forecast knows these days around today. The outermost depend on the time zone. */
const [BEHIND, AHEAD] = [6, 14];

type Point = { latitude: number; longitude: number };

/**
 * Answers that survive moving between pages, so that going back does not bring the weather in again.
 * Every day of a trip asks for the same, and all of them share one request.
 */
export class Answers<T> {
  private readonly known = new Map<string, { value: T; at: number }>();
  private readonly asked = new Map<string, Promise<boolean>>();
  constructor(private readonly keep: number) {}
  /** An answer that is not older than `age`. */
  get(key: string, age = Infinity) {
    const found = this.known.get(key);
    return found && Date.now() - found.at < age ? found.value : undefined;
  }
  /** Resolves to whether there is an answer now. */
  ask(key: string, read: () => Promise<T | undefined>): Promise<boolean> {
    if (this.get(key, this.keep) !== undefined) return Promise.resolve(true);
    let asked = this.asked.get(key);
    if (!asked) {
      asked = read()
        .then((value) => {
          if (value !== undefined) this.known.set(key, { value, at: Date.now() });
          // Nothing to say is an answer too. Only a failure is worth another try.
          return true;
        })
        .catch(() => false)
        .finally(() => this.asked.delete(key));
      this.asked.set(key, asked);
    }
    return asked;
  }
}
const forecasts = new Answers<WorldWeather>(HALF_HOUR);
const otherDays = new Answers<WorldWeatherDays>(DAY);
const points = new Map<string, Point | null>();

/** Where a place is. Links from an assistant and typed words often bring only a name. */
function usePoint(place: Place | undefined): Point | undefined {
  const client = useClient();
  const locale = useLocale();
  const { name, detail, country, timeZone, latitude, longitude } = place ?? {};
  const own = latitude !== undefined && longitude !== undefined;
  const words = [name, detail].filter(Boolean).join(', ');
  const key = [words, country, timeZone].join('/');
  const [, show] = useState(0);
  const missing = !!client && !!words && !own && !points.has(key);
  useEffect(() => {
    if (!missing) return;
    let current = true;
    locate(client, { name: name!, country, timeZone }, words, locale).then(
      (point) => {
        points.set(key, point);
        if (current) show((n) => n + 1);
      },
      // The page is complete without it.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [missing, client, key, name, country, timeZone, words, locale]);
  return own ? { latitude, longitude } : (points.get(key) ?? undefined);
}
/** The list of cities knows most places. The map of the server knows the rest. */
async function locate(client: TupaClient, place: Place, words: string, language: string) {
  const city = (await loadCities()).locate(place);
  const found =
    city ??
    ((await capabilities(client)).places ? (await client.places({ q: words, language }))[0] : null);
  return found?.latitude === undefined
    ? null
    : { latitude: found.latitude, longitude: found.longitude! };
}

/** Asks when a page opens, when someone returns to it, and again soon after a failure. */
function useAnswer<T>(
  answers: Answers<T>,
  key: string | undefined,
  read: (client: TupaClient) => Promise<T | undefined>,
) {
  const client = useClient();
  const [, show] = useState(0);
  useEffect(() => {
    if (!client || !key) return;
    let current = true;
    let timer = 0;
    const look = async () => {
      clearTimeout(timer);
      if (document.visibilityState !== 'visible') return;
      const done = await answers.ask(key, () => read(client));
      if (!current) return;
      if (done) show((n) => n + 1);
      timer = window.setTimeout(look, done ? HALF_HOUR : MINUTE);
    };
    void look();
    document.addEventListener('visibilitychange', look);
    return () => {
      current = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
    // The key says everything that `read` depends on.
  }, [client, key, answers]);
  return client && key ? key : undefined;
}

/** The weather now and in the coming days, or nothing. It never holds up a page. */
export function useWeather(place: Place | undefined) {
  const { latitude, longitude } = usePoint(place) ?? {};
  const key = useAnswer(
    forecasts,
    latitude === undefined ? undefined : `${latitude},${longitude}`,
    async (client) =>
      (await capabilities(client)).weather ? client.weather(latitude!, longitude!) : undefined,
  );
  // What the sky did hours ago says nothing about now.
  return key ? forecasts.get(key, 3 * HALF_HOUR) : undefined;
}

/** `usual` is what the time of the year brings, `measured` how it was. Neither is a forecast. */
export type DayWeather = Omit<WorldWeatherDays['days'][number], 'kind'> & {
  kind: 'forecast' | 'measured' | 'usual';
};

/** The weather of one day of a trip, however far away it is. `days` are all of them, in order. */
export function useDayWeather(
  place: Place | undefined,
  day: string,
  days: readonly string[],
): DayWeather | undefined {
  const { latitude, longitude } = usePoint(place) ?? {};
  const forecast = useWeather(place)?.days.find((one) => one.day === day);
  const away = (Date.parse(day) - Date.parse(new Date().toISOString().slice(0, 10))) / DAY;
  // Days that belong together ask together.
  const part = Math.floor(Math.max(0, days.indexOf(day)) / MOST_DAYS) * MOST_DAYS;
  const start = days[part] ?? day;
  const last = days[Math.min(days.length, part + MOST_DAYS) - 1] ?? day;
  // A plan far outside the dates of the trip would make the question too long.
  const [from, to] =
    Date.parse(last) - Date.parse(start) < MOST_DAYS * DAY ? [start, last] : [day, day];
  const key = useAnswer(
    otherDays,
    latitude === undefined || (away >= -BEHIND && away <= AHEAD)
      ? undefined
      : [latitude, longitude, from, to].join('/'),
    async (client) =>
      (await capabilities(client)).weatherDays
        ? client.weatherDays(latitude!, longitude!, from, to)
        : undefined,
  );
  if (forecast) return { ...forecast, kind: 'forecast' };
  return key ? otherDays.get(key)?.days.find((one) => one.day === day) : undefined;
}
