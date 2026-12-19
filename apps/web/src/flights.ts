// Flight schedules for Tupa Trip. The app sends a flight number and a date and
// gets back where the flight goes and when it is scheduled to leave and land,
// in local time. The app only ever talks to this endpoint; which schedule
// source answers is this Worker's business, so it can change without an app
// update. A flight found is kept for good and shared: everyone on UA 837 that day
// costs one upstream lookup, ever. If an airline retimes it later, people fix
// the times in the app. Nothing about who asked is logged or stored.

/** Where the app asks. */
export const FLIGHTS_PATH = '/api/flights';

const DAY = 24 * 60 * 60;
/** How long a location's cache keeps a found flight; the store keeps it for good. */
const KEEP_FOUND = 365 * DAY;
/** No such flight that day: ask again after a while, schedules get filed late. */
const KEEP_NONE = 6 * 60 * 60;
/** Changes when answers are shaped differently, so old ones are not served. */
const VERSION = 'v2';
/** How far back and ahead a date may be. */
const DAYS_BACK = 7;
const DAYS_AHEAD = 365;

/** The Workers rate limiting binding. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The part of the Workers cache this uses. */
export interface FlightCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

/** The part of a KV namespace this uses: a store shared by every location. */
export interface FlightStore {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl: number }): Promise<void>;
}

export interface FlightsEnv {
  /** `aerodatabox` or `mock`. Unset, or aerodatabox without a key: lookups are off. */
  FLIGHTS_SOURCE?: string;
  /** AeroDataBox API key, a Worker secret. */
  AERODATABOX_KEY?: string;
  /** AeroDataBox base URL; the marketplace it was bought through decides it. */
  AERODATABOX_URL?: string;
  /** KV namespace that keeps found flights for good, across Cloudflare locations. */
  FLIGHTS_STORE?: FlightStore;
  /** Limits how often one address may ask, so nobody can spend the shared quota. */
  FLIGHT_LIMIT?: RateLimiter;
}

export interface FlightsDeps {
  readonly fetch: typeof fetch;
  readonly cache: FlightCache | undefined;
  /** Keeps cache writes going after the answer is sent. */
  readonly waitUntil: (work: Promise<unknown>) => void;
  /** For tests. */
  readonly now?: () => Date;
}

/** One end of a flight. */
export type FlightEnd = {
  /** IATA airport code, such as "SFO". */
  readonly code: string;
  readonly icao?: string;
  readonly name: string;
  readonly city?: string;
  /** ISO 3166-1 alpha-2. */
  readonly country?: string;
  /** IANA time zone of the airport. */
  readonly tz: string;
  readonly lat?: number;
  readonly lng?: number;
  readonly terminal?: string;
  /** Scheduled local time, `YYYY-MM-DDTHH:MM`. */
  readonly time: string;
};

/** One leg of a flight number on one day. */
export type Flight = {
  /** IATA airline code, such as "UA". */
  readonly carrier: string;
  /** The number without the airline, such as "837". */
  readonly number: string;
  readonly airline?: string;
  readonly from: FlightEnd;
  readonly to: FlightEnd;
  readonly aircraft?: string;
};

export type FlightNumber = { readonly carrier: string; readonly number: string };

/** Something that knows flight schedules. */
export type FlightSource = (flight: FlightNumber, date: string) => Promise<readonly Flight[]>;

class UpstreamError extends Error {}

/** Answers /api/flights/*, or undefined for any other path. */
export async function handleFlights(
  request: Request,
  env: FlightsEnv,
  deps: FlightsDeps,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname !== FLIGHTS_PATH && !url.pathname.startsWith(`${FLIGHTS_PATH}/`)) {
    return undefined;
  }
  if (url.pathname !== `${FLIGHTS_PATH}/lookup` || request.method !== 'GET') {
    return json({ error: 'route' }, 404);
  }
  const source = sourceFor(env, deps.fetch);
  if (source === undefined) return json({ error: 'off' }, 503);

  const flight = parseFlightNumber(url.searchParams.get('number') ?? '');
  if (flight === undefined) return json({ error: 'number' }, 400);
  const now = deps.now?.() ?? new Date();
  const date = url.searchParams.get('date') ?? '';
  const offset = dayOffset(date, now);
  if (offset === undefined || offset < -DAYS_BACK || offset > DAYS_AHEAD) {
    return json({ error: 'date' }, 400);
  }

  const id = `${VERSION}/${flight.carrier}${flight.number}/${date}`;
  const cacheKey = new Request(`${url.origin}${FLIGHTS_PATH}/lookup/${id}`);
  const cached = await deps.cache?.match(cacheKey);
  if (cached !== undefined) return cached;

  const stored = await env.FLIGHTS_STORE?.get(`flight/${id}`, 'json');
  if (isAnswer(stored)) {
    const response = answer(stored.flights, keepFor(stored.flights));
    deps.waitUntil(deps.cache?.put(cacheKey, response.clone()) ?? Promise.resolve());
    return response;
  }

  if (!(await allowed(request, env))) return json({ error: 'busy' }, 429);
  let flights: readonly Flight[];
  try {
    flights = await source(flight, date);
  } catch (error) {
    if (error instanceof UpstreamError) return json({ error: 'upstream' }, 502);
    throw error;
  }
  const keep = keepFor(flights);
  const response = answer(flights, keep);
  const value = JSON.stringify({ flights });
  deps.waitUntil(
    Promise.all([
      deps.cache?.put(cacheKey, response.clone()),
      flights.length > 0
        ? env.FLIGHTS_STORE?.put(`flight/${id}`, value)
        : env.FLIGHTS_STORE?.put(`flight/${id}`, value, { expirationTtl: KEEP_NONE }),
    ]),
  );
  return response;
}

/**
 * Reads "UA837", "ua 837", "UA0837", "9C8899" or "3K 123A" into its airline
 * and number. The airline is two letters or digits, not both digits.
 */
export function parseFlightNumber(input: string): FlightNumber | undefined {
  const text = input.replace(/[\s-]+/g, '').toUpperCase();
  const match = /^([A-Z\d]{2})(\d{1,4})([A-Z]?)$/.exec(text);
  if (match === null) return undefined;
  const [, carrier = '', digits = '', suffix = ''] = match;
  if (/^\d\d$/.test(carrier)) return undefined;
  const number = String(Number(digits));
  if (number === '0') return undefined;
  return { carrier, number: `${number}${suffix}` };
}

/** Whole days from today (UTC) to `date`, or undefined if it is not a real date. */
function dayOffset(date: string, now: Date): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const time = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date) return undefined;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((time - today) / (DAY * 1000));
}

function keepFor(flights: readonly Flight[]): number {
  return flights.length === 0 ? KEEP_NONE : KEEP_FOUND;
}

function sourceFor(env: FlightsEnv, fetcher: typeof fetch): FlightSource | undefined {
  if (env.FLIGHTS_SOURCE === 'mock') return mockSource;
  if (env.FLIGHTS_SOURCE === 'aerodatabox') {
    const key = env.AERODATABOX_KEY;
    if (key === undefined || key === '') return undefined;
    return aeroDataBox(key, env.AERODATABOX_URL ?? 'https://aerodatabox.p.rapidapi.com', fetcher);
  }
  return undefined;
}

async function allowed(request: Request, env: FlightsEnv): Promise<boolean> {
  if (env.FLIGHT_LIMIT === undefined) return true;
  const key = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  return (await env.FLIGHT_LIMIT.limit({ key })).success;
}

function answer(flights: readonly Flight[], seconds: number): Response {
  return json({ flights }, 200, { 'Cache-Control': `public, max-age=${seconds}` });
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function isAnswer(value: unknown): value is { flights: readonly Flight[] } {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { flights?: unknown }).flights)
  );
}

// --- AeroDataBox ---------------------------------------------------------------

/**
 * AeroDataBox's "flight by number and date". Sold through RapidAPI and
 * API.Market, which authenticate differently; the base URL says which.
 */
export function aeroDataBox(key: string, base: string, fetcher: typeof fetch): FlightSource {
  const origin = base.replace(/\/+$/, '');
  const host = new URL(origin).host;
  const headers: Record<string, string> = host.endsWith('rapidapi.com')
    ? { 'x-rapidapi-key': key, 'x-rapidapi-host': host }
    : { 'x-api-market-key': key };
  return async (flight, date) => {
    const query = 'withAircraftImage=false&withLocation=false&dateLocalRole=Departure';
    const response = await fetcher(
      `${origin}/flights/number/${flight.carrier}${flight.number}/${date}?${query}`,
      { headers: { Accept: 'application/json', ...headers } },
    );
    if (response.status === 204 || response.status === 404) return [];
    if (!response.ok) throw new UpstreamError(`AeroDataBox answered ${response.status}`);
    const body: unknown = await response.json();
    if (!Array.isArray(body)) throw new UpstreamError('AeroDataBox sent no list');
    return thisDaysLegs(
      body.flatMap((leg) => {
        const flightLeg = fromAeroDataBox(leg, flight);
        const times = utcTimes(leg);
        return flightLeg === undefined || times === undefined ? [] : [{ ...times, leg: flightLeg }];
      }),
    );
  };
}

type Timed = { readonly leaves: number; readonly lands: number; readonly leg: Flight };

/**
 * The legs of the flight that starts on the asked day, in order. A source
 * asked for every leg leaving on a date also returns the later legs of the
 * previous day's flight under the same number: a leg that leaves from where
 * another lands, before that one has landed, is one of those.
 */
export function thisDaysLegs(legs: readonly Timed[]): Flight[] {
  return legs
    .filter(
      (later) =>
        !legs.some(
          (earlier) =>
            earlier !== later &&
            earlier.leg.to.code === later.leg.from.code &&
            later.leaves < earlier.lands,
        ),
    )
    .toSorted((a, b) => a.leaves - b.leaves)
    .map((timed) => timed.leg);
}

/** A leg's scheduled departure and arrival in UTC milliseconds. */
function utcTimes(leg: unknown): { leaves: number; lands: number } | undefined {
  const at = (side: string) => {
    const end = record(record(leg)?.[side]);
    const text =
      string(record(end?.['scheduledTime'])?.['utc']) ?? string(end?.['scheduledTimeUtc']);
    // "2026-12-20 18:45Z"
    const time = Date.parse((text ?? '').replace(' ', 'T'));
    return Number.isNaN(time) ? undefined : time;
  };
  const leaves = at('departure');
  const lands = at('arrival');
  return leaves === undefined || lands === undefined ? undefined : { leaves, lands };
}

type Loose = Record<string, unknown>;

const record = (value: unknown): Loose | undefined =>
  typeof value === 'object' && value !== null ? (value as Loose) : undefined;
const string = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
const number = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** One leg of an AeroDataBox answer, or undefined if it lacks what the app needs. */
export function fromAeroDataBox(leg: unknown, asked: FlightNumber): Flight | undefined {
  const data = record(leg);
  if (data === undefined || data['isCargo'] === true) return undefined;
  const from = endFromAeroDataBox(data['departure']);
  const to = endFromAeroDataBox(data['arrival']);
  if (from === undefined || to === undefined) return undefined;
  const airline = record(data['airline']);
  const aircraft = string(record(data['aircraft'])?.['model']);
  const name = string(airline?.['name']);
  return {
    carrier: string(airline?.['iata']) ?? asked.carrier,
    number: asked.number,
    ...(name !== undefined && { airline: name }),
    from,
    to,
    ...(aircraft !== undefined && { aircraft }),
  };
}

function endFromAeroDataBox(value: unknown): FlightEnd | undefined {
  const end = record(value);
  const airport = record(end?.['airport']);
  const code = string(airport?.['iata']);
  const tz = string(airport?.['timeZone']);
  const scheduled = record(end?.['scheduledTime']);
  // Newer answers nest the time; older ones flatten it.
  const time = localTime(string(scheduled?.['local']) ?? string(end?.['scheduledTimeLocal']));
  if (airport === undefined || code === undefined || tz === undefined || time === undefined) {
    return undefined;
  }
  const location = record(airport['location']);
  const lat = number(location?.['lat']);
  const lng = number(location?.['lon']);
  const icao = string(airport['icao']);
  const city = string(airport['municipalityName']);
  const country = string(airport['countryCode']);
  const terminal = string(end?.['terminal']);
  return {
    code,
    ...(icao !== undefined && { icao }),
    name: string(airport['name']) ?? string(airport['shortName']) ?? code,
    ...(city !== undefined && { city }),
    ...(country !== undefined && { country }),
    tz,
    ...(lat !== undefined && lng !== undefined && { lat, lng }),
    ...(terminal !== undefined && { terminal }),
    time,
  };
}

/** "2026-11-12 11:05-08:00" → "2026-11-12T11:05". */
function localTime(value: string | undefined): string | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(value ?? '');
  return match === null ? undefined : `${match[1]}T${match[2]}`;
}

// --- Mock ----------------------------------------------------------------------

type MockEnd = Omit<FlightEnd, 'time'>;

const SFO: MockEnd = {
  code: 'SFO',
  icao: 'KSFO',
  name: 'San Francisco International Airport',
  city: 'San Francisco',
  country: 'US',
  tz: 'America/Los_Angeles',
  lat: 37.619,
  lng: -122.375,
  terminal: 'I',
};
const NRT: MockEnd = {
  code: 'NRT',
  icao: 'RJAA',
  name: 'Narita International Airport',
  city: 'Tokyo',
  country: 'JP',
  tz: 'Asia/Tokyo',
  lat: 35.765,
  lng: 140.386,
  terminal: '1',
};
const HND: MockEnd = {
  code: 'HND',
  icao: 'RJTT',
  name: 'Tokyo Haneda Airport',
  city: 'Tokyo',
  country: 'JP',
  tz: 'Asia/Tokyo',
  lat: 35.552,
  lng: 139.78,
  terminal: '3',
};
const KIX: MockEnd = {
  code: 'KIX',
  icao: 'RJBB',
  name: 'Kansai International Airport',
  city: 'Osaka',
  country: 'JP',
  tz: 'Asia/Tokyo',
  lat: 34.427,
  lng: 135.244,
  terminal: '1',
};
const SEA: MockEnd = {
  code: 'SEA',
  icao: 'KSEA',
  name: 'Seattle–Tacoma International Airport',
  city: 'Seattle',
  country: 'US',
  tz: 'America/Los_Angeles',
  lat: 47.449,
  lng: -122.309,
};
const SAN: MockEnd = {
  code: 'SAN',
  icao: 'KSAN',
  name: 'San Diego International Airport',
  city: 'San Diego',
  country: 'US',
  tz: 'America/Los_Angeles',
  lat: 32.734,
  lng: -117.19,
  terminal: '2',
};
const DEN: MockEnd = {
  code: 'DEN',
  icao: 'KDEN',
  name: 'Denver International Airport',
  city: 'Denver',
  country: 'US',
  tz: 'America/Denver',
  lat: 39.862,
  lng: -104.673,
};
const PVG: MockEnd = {
  code: 'PVG',
  icao: 'ZSPD',
  name: 'Shanghai Pudong International Airport',
  city: 'Shanghai',
  country: 'CN',
  tz: 'Asia/Shanghai',
  lat: 31.143,
  lng: 121.805,
  terminal: '2',
};

type MockLeg = {
  readonly airline: string;
  readonly from: MockEnd;
  readonly leaves: string;
  readonly to: MockEnd;
  readonly lands: string;
  /** Days after leaving, by the arrival's clock. */
  readonly plusDays?: number;
  readonly aircraft?: string;
};

/** A few real-looking flights, for building the app before a source is bought. */
const MOCK: Readonly<Record<string, readonly MockLeg[]>> = {
  UA837: [
    {
      airline: 'United Airlines',
      from: SFO,
      leaves: '11:05',
      to: NRT,
      lands: '15:35',
      plusDays: 1,
      aircraft: 'Boeing 777-300ER',
    },
  ],
  JL1: [
    {
      airline: 'Japan Airlines',
      from: SFO,
      leaves: '13:05',
      to: HND,
      lands: '17:10',
      plusDays: 1,
      aircraft: 'Boeing 787-9',
    },
  ],
  UA33: [
    {
      airline: 'United Airlines',
      from: SFO,
      leaves: '10:40',
      to: KIX,
      lands: '15:20',
      plusDays: 1,
      aircraft: 'Boeing 787-9',
    },
  ],
  AS1: [{ airline: 'Alaska Airlines', from: SEA, leaves: '07:00', to: SAN, lands: '09:45' }],
  // One number, two legs: a through flight with a stop.
  F91234: [
    { airline: 'Frontier Airlines', from: SAN, leaves: '06:15', to: DEN, lands: '09:40' },
    { airline: 'Frontier Airlines', from: DEN, leaves: '10:35', to: SEA, lands: '12:30' },
  ],
  MU590: [
    {
      airline: 'China Eastern Airlines',
      from: SFO,
      leaves: '12:30',
      to: PVG,
      lands: '18:25',
      plusDays: 1,
      aircraft: 'Boeing 777-300ER',
    },
  ],
};

/** Answers from MOCK; any other number is a flight that does not exist. */
export const mockSource: FlightSource = async (flight, date) => {
  const legs = MOCK[`${flight.carrier}${flight.number}`] ?? [];
  return legs.map((leg) => ({
    carrier: flight.carrier,
    number: flight.number,
    airline: leg.airline,
    from: { ...leg.from, time: `${date}T${leg.leaves}` },
    to: { ...leg.to, time: `${addDays(date, leg.plusDays ?? 0)}T${leg.lands}` },
    ...(leg.aircraft !== undefined && { aircraft: leg.aircraft }),
  }));
};

function addDays(date: string, days: number): string {
  const time = Date.parse(`${date}T00:00:00Z`) + days * DAY * 1000;
  return new Date(time).toISOString().slice(0, 10);
}
