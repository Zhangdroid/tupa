import { appleMaps } from './apple-maps';
import type { World } from './contracts';
import { openMeteo } from './open-meteo';
import { unsplash } from './unsplash';

export const worldKeys = [
  'TUPA_UNSPLASH_KEY',
  'TUPA_APPLE_TEAM_ID',
  'TUPA_APPLE_MAPS_KEY_ID',
  'TUPA_APPLE_MAPS_KEY',
  'TUPA_WEATHER',
] as const;
export type WorldEnv = { [K in (typeof worldKeys)[number]]?: string | undefined };

export function worldFromEnvironment(env: WorldEnv, own: World = {}): World {
  const { TUPA_APPLE_TEAM_ID: team, TUPA_APPLE_MAPS_KEY_ID: id, TUPA_APPLE_MAPS_KEY: secret } = env;
  const apple = [team, id, secret].filter(Boolean).length;
  if (apple && apple < 3) throw Error('incomplete_apple_maps_key');
  if (env.TUPA_WEATHER && !['open-meteo', 'off'].includes(env.TUPA_WEATHER))
    throw Error('invalid_weather');
  return {
    photos: own.photos ?? (env.TUPA_UNSPLASH_KEY ? unsplash(env.TUPA_UNSPLASH_KEY) : undefined),
    places: own.places ?? (team && id && secret ? appleMaps({ team, id, secret }) : undefined),
    weather: own.weather ?? (env.TUPA_WEATHER === 'off' ? undefined : openMeteo()),
  };
}
