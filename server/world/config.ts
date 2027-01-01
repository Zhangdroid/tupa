import { aeroDataBox } from './aerodatabox';
import { appleMaps } from './apple-maps';
import type { World } from './contracts';
import type { WorldEnv } from './keys';
import { frankfurter } from './frankfurter';
import { openMeteo } from './open-meteo';
import { unsplash } from './unsplash';
import { webPages } from './web-pages';
import { wikimedia } from './wikimedia';

/**
 * `outside` reaches the public web and nothing else. A host that cannot promise this leaves it out,
 * and nobody can keep a page there.
 */
export function worldFromEnvironment(
  env: WorldEnv,
  own: World = {},
  outside?: typeof fetch,
): World {
  const { TUPA_APPLE_TEAM_ID: team, TUPA_APPLE_MAPS_KEY_ID: id, TUPA_APPLE_MAPS_KEY: secret } = env;
  const apple = [team, id, secret].filter(Boolean).length;
  if (apple && apple < 3) throw Error('incomplete_apple_maps_key');
  if (env.TUPA_WEATHER && !['open-meteo', 'off'].includes(env.TUPA_WEATHER))
    throw Error('invalid_weather');
  if (env.TUPA_LANDMARKS && !['wikimedia', 'off'].includes(env.TUPA_LANDMARKS))
    throw Error('invalid_landmarks');
  if (env.TUPA_RATES && !['frankfurter', 'off'].includes(env.TUPA_RATES))
    throw Error('invalid_rates');
  if (env.TUPA_PAGES && !['web', 'off'].includes(env.TUPA_PAGES)) throw Error('invalid_pages');
  return {
    photos: own.photos ?? (env.TUPA_UNSPLASH_KEY ? unsplash(env.TUPA_UNSPLASH_KEY) : undefined),
    places: own.places ?? (team && id && secret ? appleMaps({ team, id, secret }) : undefined),
    weather: own.weather ?? (env.TUPA_WEATHER === 'off' ? undefined : openMeteo()),
    landmarks: own.landmarks ?? (env.TUPA_LANDMARKS === 'off' ? undefined : wikimedia()),
    rates: own.rates ?? (env.TUPA_RATES === 'off' ? undefined : frankfurter()),
    flights:
      own.flights ?? (env.TUPA_AERODATABOX_KEY ? aeroDataBox(env.TUPA_AERODATABOX_KEY) : undefined),
    pages: own.pages ?? (outside && env.TUPA_PAGES !== 'off' ? webPages(outside) : undefined),
  };
}
