import type { WeatherCondition } from '@tupa/schemas/world';
import { z } from 'zod';
import { readJson, type WeatherSource } from './contracts';

const past = z.object({
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.int().nullable()),
    temperature_2m_max: z.array(z.number().nullable()),
    temperature_2m_min: z.array(z.number().nullable()),
  }),
});
const found = past.extend({
  current: z.object({ temperature_2m: z.number(), weather_code: z.int(), is_day: z.int() }),
});
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min';
/** The forecast looks back this far, because the archive fills up some days late. */
const BACK = 7;
/** Years that say what is usual, and days around a day that count for it too. */
const [YEARS, AROUND] = [5, 3];
const DAY = 86_400_000;
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Days without gaps, in order. */
function readDays({ daily }: z.infer<typeof past>) {
  return daily.time.flatMap((day, i) => {
    const [code, high, low] = [
      daily.weather_code[i],
      daily.temperature_2m_max[i],
      daily.temperature_2m_min[i],
    ];
    return code == null || high == null || low == null
      ? []
      : [{ day, high, low, condition: condition(code) }];
  });
}
type Sky = ReturnType<typeof readDays>[number];

/** The average temperatures and the most common sky. */
function usual(day: string, seen: readonly Sky[]) {
  const mean = (of: (sky: Sky) => number) =>
    Math.round((seen.reduce((sum, sky) => sum + of(sky), 0) / seen.length) * 10) / 10;
  const counts = new Map<WeatherCondition, number>();
  for (const { condition } of seen) counts.set(condition, (counts.get(condition) ?? 0) + 1);
  const [most] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
  return { day, high: mean((sky) => sky.high), low: mean((sky) => sky.low), condition: most };
}
/** Weather codes of the World Meteorological Organization, from calm to severe. */
function condition(code: number): WeatherCondition {
  if (code <= 1) return 'clear';
  if (code === 2) return 'partly-cloudy';
  if (code === 3) return 'cloudy';
  if (code <= 48) return 'fog';
  if (code <= 57) return 'drizzle';
  if (code <= 67) return 'rain';
  if (code <= 77) return 'snow';
  if (code <= 82) return 'rain';
  if (code <= 86) return 'snow';
  return 'thunder';
}

/** Needs no key. Its free service is for uses that are not commercial. */
export function openMeteo(transport: typeof fetch = fetch): WeatherSource {
  const credit = { source: 'Open-Meteo', sourceUrl: 'https://open-meteo.com/' };
  const archive = async (latitude: number, longitude: number, start: number, end: number) => {
    const url = new URL('https://archive-api.open-meteo.com/v1/archive');
    url.search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      start_date: dayOf(start),
      end_date: dayOf(end),
      daily: DAILY,
      timezone: 'auto',
    }).toString();
    return readDays(past.parse(await readJson(transport, url)));
  };
  return {
    name: 'Open-Meteo',
    async days(latitude, longitude, start, end) {
      const [from, to] = [Date.parse(start), Date.parse(end)];
      /** The last day that the archive is sure to know. */
      const known = Date.parse(dayOf(Date.now())) - (BACK + 1) * DAY;
      const measured =
        from <= known ? await archive(latitude, longitude, from, Math.min(to, known)) : [];
      const first = Math.max(from, known + DAY);
      if (first > to)
        return { days: measured.map((sky) => ({ ...sky, kind: 'measured' as const })), ...credit };
      // The same days in the last years that are complete.
      const before = (years: number) => {
        const day = new Date(first);
        return Date.UTC(day.getUTCFullYear() - years, day.getUTCMonth(), day.getUTCDate());
      };
      const length = to - first;
      let latest = 1;
      while (before(latest) + length + AROUND * DAY > known) latest++;
      const years = await Promise.all(
        Array.from({ length: YEARS }, async (_, i) => {
          const begin = before(latest + i);
          const seen = await archive(
            latitude,
            longitude,
            begin - AROUND * DAY,
            begin + length + AROUND * DAY,
          );
          return seen.map((sky) => ({
            ...sky,
            at: Math.round((Date.parse(sky.day) - begin) / DAY),
          }));
        }),
      );
      const all = years.flat();
      const typical = Array.from({ length: length / DAY + 1 }, (_, i) => {
        const seen = all.filter(({ at }) => Math.abs(at - i) <= AROUND);
        return seen.length ? [usual(dayOf(first + i * DAY), seen)] : [];
      }).flat();
      return {
        days: [
          ...measured.map((sky) => ({ ...sky, kind: 'measured' as const })),
          ...typical.map((sky) => ({ ...sky, kind: 'usual' as const })),
        ],
        ...credit,
      };
    },
    async at(latitude, longitude) {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.search = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        current: 'temperature_2m,weather_code,is_day',
        daily: DAILY,
        timezone: 'auto',
        past_days: String(BACK),
        forecast_days: '16',
      }).toString();
      const answer = found.parse(await readJson(transport, url));
      return {
        now: {
          temperature: answer.current.temperature_2m,
          condition: condition(answer.current.weather_code),
          daylight: answer.current.is_day === 1,
        },
        days: readDays(answer),
        ...credit,
      };
    },
  };
}
