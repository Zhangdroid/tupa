import { describe, expect, it, vi } from 'vitest';

import {
  aeroDataBox,
  fromAeroDataBox,
  handleFlights,
  mockSource,
  parseFlightNumber,
  type FlightCache,
  type FlightsEnv,
  type FlightStore,
} from './flights';

const NOW = new Date('2026-11-01T12:00:00Z');
const URL_FOR = (number: string, date = '2026-11-12') =>
  `https://tupa.one/api/flights/lookup?number=${encodeURIComponent(number)}&date=${date}`;

function memoryCache(): FlightCache & { readonly store: Map<string, Response> } {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (request) => store.get(request.url)?.clone(),
    put: async (request, response) => {
      store.set(request.url, response);
    },
  };
}

function memoryStore(): FlightStore & {
  readonly store: Map<string, string>;
  ttl: (number | undefined)[];
} {
  const store = new Map<string, string>();
  const ttl: (number | undefined)[] = [];
  return {
    store,
    ttl,
    get: async (key) => {
      const value = store.get(key);
      return value === undefined ? null : JSON.parse(value);
    },
    put: async (key, value, options) => {
      store.set(key, value);
      ttl.push(options?.expirationTtl);
    },
  };
}

function setup(fetcher: typeof fetch = vi.fn<typeof fetch>()) {
  const pending: Promise<unknown>[] = [];
  const cache = memoryCache();
  return {
    cache,
    pending,
    deps: {
      fetch: fetcher,
      cache,
      now: () => NOW,
      waitUntil: (work: Promise<unknown>) => void pending.push(work),
    },
  };
}

const adbLeg = {
  number: 'UA 837',
  airline: { name: 'United', iata: 'UA', icao: 'UAL' },
  aircraft: { model: 'Boeing 777-300ER' },
  isCargo: false,
  departure: {
    airport: {
      icao: 'KSFO',
      iata: 'SFO',
      name: 'San Francisco',
      municipalityName: 'San Francisco',
      countryCode: 'US',
      timeZone: 'America/Los_Angeles',
      location: { lat: 37.619, lon: -122.375 },
    },
    scheduledTime: { utc: '2026-11-12 19:05Z', local: '2026-11-12 11:05-08:00' },
    terminal: 'I',
  },
  arrival: {
    airport: { iata: 'NRT', name: 'Tokyo Narita', timeZone: 'Asia/Tokyo' },
    scheduledTimeLocal: '2026-11-13 15:35+09:00',
    scheduledTimeUtc: '2026-11-13 06:35Z',
  },
};

/** The previous day's UA 837 going on from Narita, which also leaves on the 12th. */
const yesterdaysOnward = {
  ...adbLeg,
  departure: {
    airport: { iata: 'NRT', name: 'Tokyo Narita', timeZone: 'Asia/Tokyo' },
    scheduledTime: { utc: '2026-11-12 08:55Z', local: '2026-11-12 17:55+09:00' },
  },
  arrival: {
    airport: { iata: 'KHH', name: 'Kaohsiung', timeZone: 'Asia/Taipei' },
    scheduledTime: { utc: '2026-11-12 13:30Z', local: '2026-11-12 21:30+08:00' },
  },
};

describe('parseFlightNumber', () => {
  it('reads the ways people type a flight', () => {
    expect(parseFlightNumber('UA837')).toEqual({ carrier: 'UA', number: '837' });
    expect(parseFlightNumber(' ua 837 ')).toEqual({ carrier: 'UA', number: '837' });
    expect(parseFlightNumber('UA0837')).toEqual({ carrier: 'UA', number: '837' });
    expect(parseFlightNumber('9C8899')).toEqual({ carrier: '9C', number: '8899' });
    expect(parseFlightNumber('3K-123A')).toEqual({ carrier: '3K', number: '123A' });
  });

  it('turns down what is not a flight number', () => {
    for (const text of ['', 'UA', '837', '12345', 'UA12345', 'UA0', 'U$12']) {
      expect(parseFlightNumber(text)).toBeUndefined();
    }
  });
});

describe('handleFlights', () => {
  it('leaves other paths alone', async () => {
    const { deps } = setup();
    const env: FlightsEnv = { FLIGHTS_SOURCE: 'mock' };
    expect(await handleFlights(new Request('https://tupa.one/'), env, deps)).toBeUndefined();
    expect(
      await handleFlights(new Request('https://tupa.one/api/flightsx'), env, deps),
    ).toBeUndefined();
  });

  it('is off without a source, or without a key for a paid one', async () => {
    const { deps } = setup();
    for (const env of [{}, { FLIGHTS_SOURCE: 'aerodatabox' }]) {
      const response = await handleFlights(new Request(URL_FOR('UA837')), env, deps);
      expect(response?.status).toBe(503);
    }
  });

  it('checks the number and the date', async () => {
    const { deps } = setup();
    const env = { FLIGHTS_SOURCE: 'mock' };
    const ask = async (url: string) => (await handleFlights(new Request(url), env, deps))?.status;
    expect(await ask(URL_FOR('hello'))).toBe(400);
    expect(await ask(URL_FOR('UA837', '2026-02-30'))).toBe(400);
    expect(await ask(URL_FOR('UA837', '2026-10-01'))).toBe(400);
    expect(await ask(URL_FOR('UA837', '2028-01-01'))).toBe(400);
    expect(await ask('https://tupa.one/api/flights/other')).toBe(404);
  });

  it('answers from the mock, with local times', async () => {
    const { deps } = setup();
    const response = await handleFlights(
      new Request(URL_FOR('ua 837')),
      { FLIGHTS_SOURCE: 'mock' },
      deps,
    );
    expect(response?.status).toBe(200);
    const body = (await response?.json()) as { flights: { from: unknown; to: unknown }[] };
    expect(body.flights).toHaveLength(1);
    expect(body.flights[0]?.from).toMatchObject({ code: 'SFO', time: '2026-11-12T11:05' });
    expect(body.flights[0]?.to).toMatchObject({ code: 'NRT', time: '2026-11-13T15:35' });
  });

  it('gives no flights for a number it does not know', async () => {
    const { deps } = setup();
    const response = await handleFlights(
      new Request(URL_FOR('ZZ9')),
      { FLIGHTS_SOURCE: 'mock' },
      deps,
    );
    expect(await response?.json()).toEqual({ flights: [] });
  });

  it('asks upstream once and shares the answer', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([adbLeg]));
    const { deps, pending, cache } = setup(fetcher);
    const store = memoryStore();
    const env = { FLIGHTS_SOURCE: 'aerodatabox', AERODATABOX_KEY: 'k', FLIGHTS_STORE: store };
    await handleFlights(new Request(URL_FOR('UA837')), env, deps);
    await Promise.all(pending);
    const again = await handleFlights(new Request(URL_FOR('UA 0837')), env, deps);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(again?.status).toBe(200);
    expect(store.store.has('flight/v2/UA837/2026-11-12')).toBe(true);
    expect(store.ttl).toEqual([undefined]);

    // Another location: its cache is empty, the shared store is not.
    cache.store.clear();
    const elsewhere = await handleFlights(new Request(URL_FOR('UA837')), env, deps);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const body = (await elsewhere?.json()) as { flights: unknown[] } | undefined;
    expect(body?.flights).toHaveLength(1);
  });

  it('keeps a found flight for good, even a soon one, and a missing one for a while', async () => {
    const store = memoryStore();
    const { deps, pending } = setup(vi.fn<typeof fetch>(async () => Response.json([adbLeg])));
    const env = { FLIGHTS_SOURCE: 'aerodatabox', AERODATABOX_KEY: 'k', FLIGHTS_STORE: store };
    await handleFlights(new Request(URL_FOR('UA837', '2026-11-02')), env, deps);
    const none = setup(vi.fn<typeof fetch>(async () => new Response(null, { status: 204 })));
    await handleFlights(new Request(URL_FOR('UA838')), env, none.deps);
    await Promise.all([...pending, ...none.pending]);
    expect(store.ttl).toEqual([undefined, 6 * 60 * 60]);
  });

  it('says so when the source fails, and caches nothing', async () => {
    const { deps, pending, cache } = setup(
      vi.fn<typeof fetch>(async () => new Response('', { status: 500 })),
    );
    const env = { FLIGHTS_SOURCE: 'aerodatabox', AERODATABOX_KEY: 'k' };
    const response = await handleFlights(new Request(URL_FOR('UA837')), env, deps);
    await Promise.all(pending);
    expect(response?.status).toBe(502);
    expect(cache.store.size).toBe(0);
  });

  it('turns away an address that asks too often', async () => {
    const { deps } = setup();
    const env = {
      FLIGHTS_SOURCE: 'mock',
      FLIGHT_LIMIT: { limit: async () => ({ success: false }) },
    };
    const response = await handleFlights(new Request(URL_FOR('UA837')), env, deps);
    expect(response?.status).toBe(429);
  });
});

describe('aeroDataBox', () => {
  it('signs requests for the marketplace it came from', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([]));
    await aeroDataBox(
      'k',
      'https://aerodatabox.p.rapidapi.com',
      fetcher,
    )({ carrier: 'UA', number: '837' }, '2026-11-12');
    await aeroDataBox(
      'k',
      'https://prod.api.market/api/v1/aedbx/aerodatabox/',
      fetcher,
    )({ carrier: 'UA', number: '837' }, '2026-11-12');
    const [rapid, market] = fetcher.mock.calls;
    expect(rapid?.[0]).toMatch(
      /^https:\/\/aerodatabox\.p\.rapidapi\.com\/flights\/number\/UA837\/2026-11-12\?/,
    );
    expect(rapid?.[1]?.headers).toMatchObject({
      'x-rapidapi-key': 'k',
      'x-rapidapi-host': 'aerodatabox.p.rapidapi.com',
    });
    expect(market?.[0]).toMatch(
      /^https:\/\/prod\.api\.market\/api\/v1\/aedbx\/aerodatabox\/flights\/number\//,
    );
    expect(market?.[1]?.headers).toMatchObject({ 'x-api-market-key': 'k' });
  });
});

describe('the legs of one day', () => {
  it("drops the previous day's flight going on, and keeps a real stop", async () => {
    const asked = { carrier: 'UA', number: '837' };
    const source = (legs: unknown[]) =>
      aeroDataBox('k', 'https://aerodatabox.p.rapidapi.com', async () => Response.json(legs))(
        asked,
        '2026-11-12',
      );
    const route = (legs: readonly { from: { code: string }; to: { code: string } }[]) =>
      legs.map((leg) => `${leg.from.code}-${leg.to.code}`);
    expect(route(await source([yesterdaysOnward, adbLeg]))).toEqual(['SFO-NRT']);
    const onward = {
      ...yesterdaysOnward,
      departure: {
        ...yesterdaysOnward.departure,
        scheduledTime: { utc: '2026-11-13 08:55Z', local: '2026-11-13 17:55+09:00' },
      },
      arrival: {
        ...yesterdaysOnward.arrival,
        scheduledTime: { utc: '2026-11-13 13:30Z', local: '2026-11-13 21:30+08:00' },
      },
    };
    expect(route(await source([onward, adbLeg]))).toEqual(['SFO-NRT', 'NRT-KHH']);
  });
});

describe('fromAeroDataBox', () => {
  it('keeps what the app needs, in local time', () => {
    expect(fromAeroDataBox(adbLeg, { carrier: 'UA', number: '837' })).toEqual({
      carrier: 'UA',
      number: '837',
      airline: 'United',
      aircraft: 'Boeing 777-300ER',
      from: {
        code: 'SFO',
        icao: 'KSFO',
        name: 'San Francisco',
        city: 'San Francisco',
        country: 'US',
        tz: 'America/Los_Angeles',
        lat: 37.619,
        lng: -122.375,
        terminal: 'I',
        time: '2026-11-12T11:05',
      },
      to: { code: 'NRT', name: 'Tokyo Narita', tz: 'Asia/Tokyo', time: '2026-11-13T15:35' },
    });
  });

  it('drops cargo and legs without times or zones', () => {
    const asked = { carrier: 'UA', number: '837' };
    expect(fromAeroDataBox({ ...adbLeg, isCargo: true }, asked)).toBeUndefined();
    expect(
      fromAeroDataBox({ ...adbLeg, arrival: { airport: { iata: 'NRT' } } }, asked),
    ).toBeUndefined();
    expect(fromAeroDataBox(null, asked)).toBeUndefined();
  });
});

describe('mockSource', () => {
  it('has a flight with a stop', async () => {
    const legs = await mockSource({ carrier: 'F9', number: '1234' }, '2026-11-12');
    expect(legs.map((leg) => `${leg.from.code}-${leg.to.code}`)).toEqual(['SAN-DEN', 'DEN-SEA']);
  });
});
