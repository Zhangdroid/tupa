import { describe, expect, it, vi } from 'vite-plus/test';

import {
  conditionOf,
  fromWeatherKit,
  handleWeather,
  importKey,
  parseQuery,
  signToken,
  type WeatherCache,
} from './weather';

const NOW = new Date('2026-11-12T00:00:00Z');
const AT = (query: string) => `https://tupa.one/api/weather/at?${query}`;
const KYOTO = 'lat=35.0116&lng=135.7681&tz=Asia/Tokyo';

function memoryCache(): WeatherCache & { readonly store: Map<string, Response> } {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (request) => store.get(request.url)?.clone(),
    put: async (request, response) => void store.set(request.url, response),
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

/** A P-256 key as Apple hands it out: PKCS #8 in PEM. */
async function testKey(): Promise<{ pem: string; publicKey: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const der = new Uint8Array(
    (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer,
  );
  let text = '';
  for (const byte of der) text += String.fromCharCode(byte);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(text)}\n-----END PRIVATE KEY-----`;
  return { pem, publicKey: pair.publicKey };
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

const kitAnswer = {
  currentWeather: { temperature: 12.4, conditionCode: 'MostlyCloudy', daylight: true },
  forecastDaily: {
    days: [
      {
        forecastStart: '2026-11-12T15:00:00Z',
        temperatureMax: 16.6,
        temperatureMin: 7.2,
        conditionCode: 'Drizzle',
      },
      { forecastStart: 'nonsense', temperatureMax: 1, temperatureMin: 0, conditionCode: 'Clear' },
    ],
  },
};

describe('handleWeather', () => {
  it('ignores other paths and is off without a source', async () => {
    const { deps } = setup();
    expect(await handleWeather(new Request('https://tupa.one/'), {}, deps)).toBeUndefined();
    const off = await handleWeather(new Request(AT(KYOTO)), {}, deps);
    expect(off?.status).toBe(503);
    const keyless = await handleWeather(
      new Request(AT(KYOTO)),
      { WEATHER_SOURCE: 'weatherkit' },
      deps,
    );
    expect(keyless?.status).toBe(503);
  });

  it('turns away a bad place', async () => {
    const { deps } = setup();
    const env = { WEATHER_SOURCE: 'mock' };
    for (const query of ['lat=91&lng=0&tz=UTC', 'lat=1&lng=2&tz=Mars/Base', 'lng=2&tz=UTC']) {
      const response = await handleWeather(new Request(AT(query)), env, deps);
      expect(response?.status).toBe(400);
    }
  });

  it('answers from the mock, and shares the answer for a rounded place', async () => {
    const { deps, cache, pending } = setup();
    const env = { WEATHER_SOURCE: 'mock' };
    const response = await handleWeather(new Request(AT(KYOTO)), env, deps);
    expect(response?.status).toBe(200);
    const body = (await response?.json()) as { source: string; days: { date: string }[] };
    expect(body.source).toBe('mock');
    expect(body.days[0]?.date).toBe('2026-11-12');
    await Promise.all(pending);
    expect([...cache.store.keys()]).toEqual([
      'https://tupa.one/api/weather/at/v1/mock/35.01,135.77/Asia/Tokyo',
    ]);
  });

  it('signs a WeatherKit request and reads its answer', async () => {
    const { pem, publicKey } = await testKey();
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(kitAnswer));
    const { deps } = setup(fetcher);
    const env = {
      WEATHER_SOURCE: 'weatherkit',
      WEATHERKIT_KEY: pem,
      WEATHERKIT_KEY_ID: 'KEY123',
      WEATHERKIT_TEAM_ID: 'TEAM456',
      WEATHERKIT_SERVICE_ID: 'one.tupa.weather',
    };
    const response = await handleWeather(new Request(AT(KYOTO)), env, deps);
    expect(response?.status).toBe(200);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url instanceof URL ? url.href : url).toBe(
      'https://weatherkit.apple.com/api/v1/weather/en/35.01/135.77?dataSets=currentWeather%2CforecastDaily&timezone=Asia%2FTokyo',
    );
    const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? '';
    const [header = '', payload = '', signature = ''] = token.split('.');
    expect(JSON.parse(new TextDecoder().decode(fromBase64url(header)))).toEqual({
      alg: 'ES256',
      kid: 'KEY123',
      id: 'TEAM456.one.tupa.weather',
    });
    expect(JSON.parse(new TextDecoder().decode(fromBase64url(payload)))).toMatchObject({
      iss: 'TEAM456',
      sub: 'one.tupa.weather',
    });
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      fromBase64url(signature),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    expect(valid).toBe(true);
  });

  it('says so when WeatherKit fails, and caches nothing', async () => {
    const { pem } = await testKey();
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 401 }));
    const { deps, cache } = setup(fetcher);
    const env = {
      WEATHER_SOURCE: 'weatherkit',
      WEATHERKIT_KEY: pem,
      WEATHERKIT_KEY_ID: 'K',
      WEATHERKIT_TEAM_ID: 'T',
      WEATHERKIT_SERVICE_ID: 'S',
    };
    const response = await handleWeather(new Request(AT(KYOTO)), env, deps);
    expect(response?.status).toBe(502);
    expect(cache.store.size).toBe(0);
  });
});

describe('fromWeatherKit', () => {
  it('keeps the temperature, the kind of weather and the local date', () => {
    expect(fromWeatherKit(kitAnswer, 'Asia/Tokyo')).toEqual({
      source: 'apple',
      attribution: 'https://weatherkit.apple.com/legal-attribution.html',
      now: { temp: 12, condition: 'cloudy', daylight: true },
      days: [{ date: '2026-11-13', high: 17, low: 7, condition: 'drizzle' }],
    });
  });
});

describe('conditionOf', () => {
  it('sorts codes into kinds, and unknown ones into cloudy', () => {
    expect(conditionOf('ScatteredThunderstorms')).toBe('thunder');
    expect(conditionOf('WintryMix')).toBe('sleet');
    expect(conditionOf('SomethingNew')).toBe('cloudy');
  });
});

describe('parseQuery', () => {
  it('rounds to about a kilometer', () => {
    expect(parseQuery(new URLSearchParams(KYOTO))).toEqual({
      lat: 35.01,
      lng: 135.77,
      tz: 'Asia/Tokyo',
    });
  });
});

describe('signToken', () => {
  it('makes a token that lasts an hour', async () => {
    const { pem } = await testKey();
    const token = await signToken(
      { key: pem, keyId: 'K', teamId: 'T', serviceId: 'S' },
      await importKey(pem),
      1000,
    );
    const payload = token.split('.')[1] ?? '';
    expect(JSON.parse(new TextDecoder().decode(fromBase64url(payload)))).toEqual({
      iss: 'T',
      iat: 1000,
      exp: 4600,
      sub: 'S',
    });
  });
});
