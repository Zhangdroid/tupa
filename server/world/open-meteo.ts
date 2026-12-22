import type { WeatherCondition } from '@tupa/schemas/world';
import { z } from 'zod';
import { readJson, type WeatherSource } from './contracts';

const found = z.object({
  current: z.object({ temperature_2m: z.number(), weather_code: z.int(), is_day: z.int() }),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.int().nullable()),
    temperature_2m_max: z.array(z.number().nullable()),
    temperature_2m_min: z.array(z.number().nullable()),
  }),
});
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
  return {
    async at(latitude, longitude) {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.search = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        current: 'temperature_2m,weather_code,is_day',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min',
        timezone: 'auto',
        forecast_days: '16',
      }).toString();
      const { current, daily } = found.parse(await readJson(transport, url));
      return {
        now: {
          temperature: current.temperature_2m,
          condition: condition(current.weather_code),
          daylight: current.is_day === 1,
        },
        days: daily.time.flatMap((day, i) => {
          const [code, high, low] = [
            daily.weather_code[i],
            daily.temperature_2m_max[i],
            daily.temperature_2m_min[i],
          ];
          return code == null || high == null || low == null
            ? []
            : [{ day, high, low, condition: condition(code) }];
        }),
        source: 'Open-Meteo',
        sourceUrl: 'https://open-meteo.com/',
      };
    },
  };
}
