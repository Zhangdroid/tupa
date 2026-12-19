// Weather at a trip's destination for Tupa Trip's briefing. The app sends the
// destination's coordinates and time zone, never the person's own location,
// and gets back the weather there now and for the next days, in °C, with each
// condition sorted into a few kinds the app can put into words. Apple's
// WeatherKit answers; answers are shared by everyone going to the same place
// for half an hour. Nothing about who asked is logged or stored.

/** Where the app asks. */
export const WEATHER_PATH = '/api/weather';

/** How long one answer is shared: weather moves, but not by the minute. */
const KEEP = 30 * 60;
/** Coordinates are rounded to this many decimals (about a kilometer), so a city shares one answer. */
const PLACES = 2;
/** WeatherKit tokens are made for an hour and replaced a little before. */
const TOKEN_LIFE = 60 * 60;
const TOKEN_MARGIN = 5 * 60;
/** Where WeatherKit asks apps to credit it. */
const APPLE_ATTRIBUTION = 'https://weatherkit.apple.com/legal-attribution.html';

/** The kinds of weather the app has words for. */
export type Condition =
  | 'clear'
  | 'partlyCloudy'
  | 'cloudy'
  | 'fog'
  | 'haze'
  | 'windy'
  | 'drizzle'
  | 'rain'
  | 'thunder'
  | 'snow'
  | 'sleet';

export type WeatherNow = {
  /** °C, to the nearest degree. */
  readonly temp: number;
  readonly condition: Condition;
  /** The sun is up. */
  readonly daylight: boolean;
};

export type WeatherDay = {
  /** Local date at the place, `YYYY-MM-DD`. */
  readonly date: string;
  readonly high: number;
  readonly low: number;
  readonly condition: Condition;
};

export type Weather = {
  /** Who it is from: the app credits Apple Weather when it is `apple`. */
  readonly source: 'apple' | 'mock';
  /** The page the credit links to. */
  readonly attribution?: string;
  readonly now?: WeatherNow;
  readonly days: readonly WeatherDay[];
};

export type WeatherQuery = { readonly lat: number; readonly lng: number; readonly tz: string };

/** Something that knows the weather. */
export type WeatherSource = (query: WeatherQuery) => Promise<Weather>;

/** The parts of the Workers cache and rate limiter this uses. */
export interface WeatherCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}
interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface WeatherEnv {
  /** `weatherkit` or `mock`. Unset, or WeatherKit without its key: weather is off. */
  WEATHER_SOURCE?: string;
  /** The WeatherKit private key (.p8, PEM), a Worker secret. */
  WEATHERKIT_KEY?: string;
  /** The key's ID, from Certificates, Identifiers & Profiles. */
  WEATHERKIT_KEY_ID?: string;
  /** The Apple developer team the key belongs to. */
  WEATHERKIT_TEAM_ID?: string;
  /** The Services ID registered for WeatherKit, such as `one.tupa.weather`. */
  WEATHERKIT_SERVICE_ID?: string;
  /** Limits how often one address may ask, so nobody can spend the shared quota. */
  WEATHER_LIMIT?: RateLimiter;
}

export interface WeatherDeps {
  readonly fetch: typeof fetch;
  readonly cache: WeatherCache | undefined;
  readonly waitUntil: (work: Promise<unknown>) => void;
  /** For tests. */
  readonly now?: () => Date;
}

class UpstreamError extends Error {}

/** Answers /api/weather/*, or undefined for any other path. */
export async function handleWeather(
  request: Request,
  env: WeatherEnv,
  deps: WeatherDeps,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname !== WEATHER_PATH && !url.pathname.startsWith(`${WEATHER_PATH}/`)) {
    return undefined;
  }
  if (url.pathname !== `${WEATHER_PATH}/at` || request.method !== 'GET') {
    return json({ error: 'route' }, 404);
  }
  const source = sourceFor(env, deps);
  if (source === undefined) return json({ error: 'off' }, 503);

  const query = parseQuery(url.searchParams);
  if (query === undefined) return json({ error: 'place' }, 400);

  const cacheKey = new Request(
    // The source is in the key, so made-up weather is never served as real.
    `${url.origin}${WEATHER_PATH}/at/v1/${env.WEATHER_SOURCE ?? ''}/${query.lat.toFixed(PLACES)},${query.lng.toFixed(PLACES)}/${query.tz}`,
  );
  const cached = await deps.cache?.match(cacheKey);
  if (cached !== undefined) return cached;

  if (!(await allowed(request, env))) return json({ error: 'busy' }, 429);
  let weather: Weather;
  try {
    weather = await source(query);
  } catch (error) {
    if (error instanceof UpstreamError) return json({ error: 'upstream' }, 502);
    throw error;
  }
  const response = json(weather, 200, { 'Cache-Control': `public, max-age=${KEEP}` });
  deps.waitUntil(deps.cache?.put(cacheKey, response.clone()) ?? Promise.resolve());
  return response;
}

/** Reads `lat`, `lng` and `tz`, rounding the coordinates; undefined if any is off. */
export function parseQuery(params: URLSearchParams): WeatherQuery | undefined {
  const lat = Number(params.get('lat') ?? 'x');
  const lng = Number(params.get('lng') ?? 'x');
  const tz = params.get('tz') ?? '';
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  if (!validZone(tz)) return undefined;
  const round = (value: number) => Number(value.toFixed(PLACES));
  return { lat: round(lat), lng: round(lng), tz };
}

function validZone(tz: string): boolean {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function sourceFor(env: WeatherEnv, deps: WeatherDeps): WeatherSource | undefined {
  if (env.WEATHER_SOURCE === 'mock') return mockSource(deps.now?.() ?? new Date());
  if (env.WEATHER_SOURCE !== 'weatherkit') return undefined;
  const { WEATHERKIT_KEY, WEATHERKIT_KEY_ID, WEATHERKIT_TEAM_ID, WEATHERKIT_SERVICE_ID } = env;
  if (!WEATHERKIT_KEY || !WEATHERKIT_KEY_ID || !WEATHERKIT_TEAM_ID || !WEATHERKIT_SERVICE_ID) {
    return undefined;
  }
  return weatherKit(
    {
      key: WEATHERKIT_KEY,
      keyId: WEATHERKIT_KEY_ID,
      teamId: WEATHERKIT_TEAM_ID,
      serviceId: WEATHERKIT_SERVICE_ID,
    },
    deps.fetch,
    deps.now ?? (() => new Date()),
  );
}

async function allowed(request: Request, env: WeatherEnv): Promise<boolean> {
  if (env.WEATHER_LIMIT === undefined) return true;
  const key = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  return (await env.WEATHER_LIMIT.limit({ key })).success;
}

export type WeatherKitCredentials = {
  readonly key: string;
  readonly keyId: string;
  readonly teamId: string;
  readonly serviceId: string;
};

/** Asks Apple's WeatherKit REST API for the weather now and the daily forecast. */
export function weatherKit(
  credentials: WeatherKitCredentials,
  fetcher: typeof fetch,
  now: () => Date,
): WeatherSource {
  const token = tokenMaker(credentials, now);
  return async ({ lat, lng, tz }) => {
    const url = new URL(`https://weatherkit.apple.com/api/v1/weather/en/${lat}/${lng}`);
    url.searchParams.set('dataSets', 'currentWeather,forecastDaily');
    url.searchParams.set('timezone', tz);
    const response = await fetcher(url, { headers: { Authorization: `Bearer ${await token()}` } });
    if (!response.ok) throw new UpstreamError(`WeatherKit answered ${response.status}`);
    return fromWeatherKit(await response.json(), tz);
  };
}

/** Reads a WeatherKit answer into what the app needs. */
export function fromWeatherKit(body: unknown, tz: string): Weather {
  const root = record(body);
  const current = record(root?.['currentWeather']);
  const temp = number(current?.['temperature']);
  const code = string(current?.['conditionCode']);
  const now: WeatherNow | undefined =
    temp === undefined || code === undefined
      ? undefined
      : {
          temp: Math.round(temp),
          condition: conditionOf(code),
          daylight: current?.['daylight'] === true,
        };
  const list = record(root?.['forecastDaily'])?.['days'];
  const days = (Array.isArray(list) ? list : []).flatMap((value): WeatherDay[] => {
    const day = record(value);
    const start = string(day?.['forecastStart']);
    const high = number(day?.['temperatureMax']);
    const low = number(day?.['temperatureMin']);
    const dayCode = string(day?.['conditionCode']);
    if (start === undefined || high === undefined || low === undefined || dayCode === undefined) {
      return [];
    }
    const time = Date.parse(start);
    if (Number.isNaN(time)) return [];
    return [
      {
        date: localDate(new Date(time), tz),
        high: Math.round(high),
        low: Math.round(low),
        condition: conditionOf(dayCode),
      },
    ];
  });
  return {
    source: 'apple',
    attribution: APPLE_ATTRIBUTION,
    ...(now !== undefined && { now }),
    days,
  };
}

const CONDITIONS: Readonly<Record<string, Condition>> = {
  Clear: 'clear',
  MostlyClear: 'clear',
  Hot: 'clear',
  Frigid: 'clear',
  PartlyCloudy: 'partlyCloudy',
  MostlyCloudy: 'cloudy',
  Cloudy: 'cloudy',
  Foggy: 'fog',
  Haze: 'haze',
  Smoky: 'haze',
  BlowingDust: 'haze',
  Breezy: 'windy',
  Windy: 'windy',
  Hurricane: 'windy',
  TropicalStorm: 'windy',
  Drizzle: 'drizzle',
  FreezingDrizzle: 'drizzle',
  Rain: 'rain',
  HeavyRain: 'rain',
  SunShowers: 'rain',
  FreezingRain: 'rain',
  IsolatedThunderstorms: 'thunder',
  ScatteredThunderstorms: 'thunder',
  StrongStorms: 'thunder',
  Thunderstorms: 'thunder',
  Snow: 'snow',
  HeavySnow: 'snow',
  Flurries: 'snow',
  SunFlurries: 'snow',
  Blizzard: 'snow',
  BlowingSnow: 'snow',
  Sleet: 'sleet',
  WintryMix: 'sleet',
  Hail: 'sleet',
};

/** Sorts a WeatherKit condition code into a kind the app has words for. */
export function conditionOf(code: string): Condition {
  return CONDITIONS[code] ?? 'cloudy';
}

/** The local date of an instant in a time zone, `YYYY-MM-DD`. */
function localDate(at: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * Makes WeatherKit's ES256 JSON Web Token from the team's key, and keeps it
 * until shortly before it runs out.
 */
function tokenMaker(credentials: WeatherKitCredentials, now: () => Date): () => Promise<string> {
  let kept: { token: string; until: number } | undefined;
  let key: Promise<CryptoKey> | undefined;
  return async () => {
    const seconds = Math.floor(now().getTime() / 1000);
    if (kept !== undefined && seconds < kept.until) return kept.token;
    key ??= importKey(credentials.key);
    const token = await signToken(credentials, await key, seconds);
    kept = { token, until: seconds + TOKEN_LIFE - TOKEN_MARGIN };
    return token;
  };
}

export async function signToken(
  credentials: WeatherKitCredentials,
  key: CryptoKey,
  issuedAt: number,
): Promise<string> {
  const header = {
    alg: 'ES256',
    kid: credentials.keyId,
    id: `${credentials.teamId}.${credentials.serviceId}`,
  };
  const payload = {
    iss: credentials.teamId,
    iat: issuedAt,
    exp: issuedAt + TOKEN_LIFE,
    sub: credentials.serviceId,
  };
  const encoder = new TextEncoder();
  const unsigned = `${base64url(encoder.encode(JSON.stringify(header)))}.${base64url(
    encoder.encode(JSON.stringify(payload)),
  )}`;
  // WebCrypto signs ECDSA as r and s side by side, which is what JWS wants.
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(unsigned),
  );
  return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}

/** Reads a PEM PKCS #8 P-256 key, as Apple's .p8 files are. */
export function importKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
  ]);
}

function base64url(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Made-up weather for local work: steady for a place, so screens can be compared. */
export function mockSource(today: Date): WeatherSource {
  const kinds: readonly Condition[] = ['clear', 'partlyCloudy', 'cloudy', 'rain', 'clear', 'snow'];
  return async ({ lat, lng, tz }) => {
    const seed = Math.abs(Math.round(lat * 7 + lng * 3));
    const base = Math.round(25 - Math.abs(lat) * 0.4);
    const days = Array.from({ length: 10 }, (_, index): WeatherDay => {
      const date = localDate(new Date(today.getTime() + index * 86_400_000), tz);
      const high = base + ((seed + index) % 5);
      return {
        date,
        high,
        low: high - 7,
        condition: kinds[(seed + index) % kinds.length] ?? 'clear',
      };
    });
    const hour = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(
        today,
      ),
    );
    return {
      source: 'mock',
      now: {
        temp: base + (seed % 5) - 3,
        condition: kinds[seed % kinds.length] ?? 'clear',
        daylight: hour >= 7 && hour < 18,
      },
      days,
    };
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}
function string(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}
