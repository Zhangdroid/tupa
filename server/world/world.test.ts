import { expect, it, vi } from 'vite-plus/test';
import { fixture } from '../runtime/test-installation';
import { aeroDataBox } from './aerodatabox';
import { appleMaps } from './apple-maps';
import { worldFromEnvironment } from './config';
import { frankfurter } from './frankfurter';
import { openMeteo } from './open-meteo';
import { unsplash } from './unsplash';
import { wikimedia } from './wikimedia';

type Reply = { status?: number; body: unknown };
/** Answers like the real service and remembers what it was asked. */
function stand(reply: (url: URL, headers: Headers) => Reply) {
  const calls: { url: URL; headers: Headers }[] = [];
  const transport: typeof fetch = async (input, init) => {
    const call = { url: new URL(input as URL), headers: new Headers(init?.headers) };
    calls.push(call);
    const { status = 200, body } = reply(call.url, call.headers);
    return Response.json(body, { status });
  };
  return { calls, transport };
}

const photo = {
  id: 'kyoto-1',
  width: 6000,
  height: 4000,
  color: '#26404c',
  alt_description: 'a pagoda at dusk',
  urls: { raw: 'https://images.unsplash.com/photo-1?ixid=abc' },
  links: { html: 'https://unsplash.com/photos/kyoto-1' },
  user: { name: 'Aiko', links: { html: 'https://unsplash.com/@aiko' } },
};

it('searches photos once for everyone and credits the photographer', async () => {
  const { calls, transport } = stand(() => ({ body: { results: [photo] } }));
  const { client } = await fixture({
    version: 1,
    world: { photos: unsplash('secret-key', transport) },
  });
  const [found] = await client.photos('Kyoto');
  await client.photos('kyoto');
  expect(calls).toHaveLength(1);
  expect(calls[0]!.headers.get('authorization')).toBe('Client-ID secret-key');
  // The parameters in the address count views for the photographer.
  expect(found!.url).toBe(photo.urls.raw);
  expect(found!.authorUrl).toBe('https://unsplash.com/@aiko?utm_source=tupa&utm_medium=referral');
  await client.usePhoto('kyoto-1');
  expect(calls[1]!.url.pathname).toBe('/photos/kyoto-1/download');
});

it('signs in to Apple Maps, renews a refused token and skips suggested searches', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const secret = `-----BEGIN PRIVATE KEY-----\\n${der.toString('base64')}\\n-----END PRIVATE KEY-----`;
  let tokens = 0;
  const { calls, transport } = stand((url, headers) => {
    if (url.pathname === '/v1/token')
      return { body: { accessToken: `token-${++tokens}`, expiresInSeconds: 1800 } };
    if (headers.get('authorization') === 'Bearer token-1') return { status: 401, body: {} };
    return {
      body: {
        results: [
          { displayLines: ['Hotels', 'Search Nearby'], completionUrl: '/v1/search?q=Hotels' },
          {
            displayLines: ['Hotel Granvia', 'Shimogyo Ward, Kyoto, Japan'],
            location: { lat: 34.9858, lng: 135.7588 },
          },
        ],
      },
    };
  });
  const places = appleMaps({ team: 'TEAM', id: 'KEY', secret }, transport);
  const { client } = await fixture({ version: 1, world: { places } });
  expect(
    await client.places({
      q: 'hotel',
      language: 'zh-Hans',
      latitude: 35.0116,
      longitude: 135.7681,
    }),
  ).toEqual([
    {
      name: 'Hotel Granvia',
      detail: 'Shimogyo Ward, Kyoto, Japan',
      latitude: 34.9858,
      longitude: 135.7588,
    },
  ]);
  const [head, body, signature] = calls[0]!.headers.get('authorization')!.slice(7).split('.');
  const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
  expect(read(head!)).toEqual({ alg: 'ES256', kid: 'KEY', typ: 'JWT' });
  expect(read(body!)).toMatchObject({ iss: 'TEAM', scope: 'server_api' });
  expect(
    await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.publicKey,
      Buffer.from(signature!, 'base64url'),
      Buffer.from(`${head}.${body}`),
    ),
  ).toBe(true);
  const asked = calls.at(-1)!.url.searchParams;
  expect(asked.get('lang')).toBe('zh-Hans');
  expect(asked.get('searchLocation')).toBe('35,135.8');
  expect(tokens).toBe(2);
});

it('asks for the weather of an area, not of an address', async () => {
  const { calls, transport } = stand(() => ({
    body: {
      current: { temperature_2m: 3.4, weather_code: 71, is_day: 0 },
      daily: {
        time: ['2026-12-22', '2026-12-23'],
        weather_code: [2, null],
        temperature_2m_max: [8.1, null],
        temperature_2m_min: [-1, null],
      },
    },
  }));
  const { client } = await fixture({ version: 1, world: { weather: openMeteo(transport) } });
  expect(await client.weather(35.01163, 135.76814)).toMatchObject({
    now: { temperature: 3.4, condition: 'snow', daylight: false },
    days: [{ day: '2026-12-22', high: 8.1, low: -1, condition: 'partly-cloudy' }],
  });
  await client.weather(35.04, 135.79);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url.searchParams.get('latitude')).toBe('35');
});

it('says how past days were and what far days usually bring', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-22T10:00:00Z'), toFake: ['Date'] });
  try {
    const { calls, transport } = stand((url) => {
      const [start, end] = ['start_date', 'end_date'].map((key) =>
        Date.parse(url.searchParams.get(key)!),
      ) as [number, number];
      const time = Array.from({ length: (end - start) / 86_400_000 + 1 }, (_, i) =>
        new Date(start + i * 86_400_000).toISOString().slice(0, 10),
      );
      const year = Number(time[0]!.slice(0, 4));
      return {
        body: {
          daily: {
            time,
            // It rained in one of the five years.
            weather_code: time.map(() => (year === 2024 ? 61 : 2)),
            temperature_2m_max: time.map(() => year - 2000),
            temperature_2m_min: time.map(() => 4),
          },
        },
      };
    });
    const { client } = await fixture({ version: 1, world: { weather: openMeteo(transport) } });
    expect(await client.world()).toMatchObject({ weather: true, weatherDays: true });
    const far = await client.weatherDays(35.01, 135.77, '2027-04-05', '2027-04-07');
    // The last five springs, 2022 to 2026.
    expect(calls.map(({ url }) => url.searchParams.get('start_date')!.slice(0, 4))).toEqual([
      '2026',
      '2025',
      '2024',
      '2023',
      '2022',
    ]);
    const sky = { high: 24, low: 4, condition: 'partly-cloudy', kind: 'usual' };
    expect(far.days).toEqual(['05', '06', '07'].map((day) => ({ day: `2027-04-${day}`, ...sky })));
    // Far away is the same for a day, for everyone.
    await client.weatherDays(35.02, 135.79, '2027-04-05', '2027-04-07');
    expect(calls).toHaveLength(5);

    const over = await client.weatherDays(35.01, 135.77, '2024-05-01', '2024-05-02');
    expect(over.days.map(({ kind, condition }) => [kind, condition])).toEqual([
      ['measured', 'rain'],
      ['measured', 'rain'],
    ]);
    // A long trip that has begun: first how it was, then what is usual.
    const long = await client.weatherDays(35.01, 135.77, '2026-12-10', '2027-01-20');
    expect(long.days).toHaveLength(42);
    expect(long.days.findIndex(({ kind }) => kind === 'usual')).toBe(5);
    await expect(
      client.weatherDays(35.01, 135.77, '2027-01-01', '2027-12-31'),
    ).rejects.toMatchObject({ status: 400 });
  } finally {
    vi.useRealTimers();
  }
});

/** What Wikipedia knows about two places near each other. */
const wiki = (license: string) => (url: URL) => {
  const asked = url.searchParams;
  if (asked.get('list') === 'geosearch')
    return { body: { query: { geosearch: [{ title: 'Q1' }, { title: 'Q2' }] } } };
  if (asked.get('action') === 'wbgetentities')
    return {
      body: {
        entities: {
          Q1: {
            labels: { en: { value: 'Tenryū-ji' }, zh: { value: '天龍寺' } },
            sitelinks: { enwiki: { title: 'Tenryū-ji' }, zhwiki: { title: '天龍寺' } },
          },
          Q2: { labels: { en: { value: 'Hidden shrine' } }, sitelinks: {} },
        },
      },
    };
  if (asked.get('prop') === 'pageimages')
    return { body: { query: { pages: [{ pageimage: 'Tenryuji.jpg' }] } } };
  if (asked.get('prop') === 'imageinfo')
    return {
      body: {
        query: {
          pages: [
            {
              imageinfo: [
                {
                  thumburl: 'https://upload.wikimedia.org/thumb/Tenryuji.jpg/960px-Tenryuji.jpg',
                  thumbwidth: 960,
                  thumbheight: 640,
                  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Tenryuji.jpg',
                  extmetadata: {
                    LicenseShortName: { value: license },
                    LicenseUrl: { value: 'http://creativecommons.org/licenses/by-sa/4.0' },
                    Artist: { value: '<a href="//example.org">Aiko &amp; Ren</a>' },
                  },
                },
              ],
            },
          ],
        },
      },
    };
  return {
    body: {
      type: 'standard',
      extract: 'A temple in the west of the city, known for a garden older than its buildings.',
      content_urls: { desktop: { page: `https://${url.host}${url.pathname}` } },
    },
  };
};

it('shows a sight only when one nearby has exactly its name', async () => {
  const { calls, transport } = stand(wiki('CC BY-SA 4.0'));
  const { client } = await fixture({ version: 1, world: { landmarks: wikimedia(transport) } });
  const at = { latitude: 35.01583, longitude: 135.67412 };
  const found = await client.landmark({ name: 'Tenryuji', ...at, language: 'zh-Hans' });
  expect(found).toMatchObject({
    photo: { author: 'Aiko & Ren', license: 'CC BY-SA 4.0', width: 960 },
    summary: { url: expect.stringContaining('https://zh.wikipedia.org/') },
  });
  expect(found!.photo!.smallUrl).toContain('/250px-');
  // Not the street the plan is on.
  expect(calls[0]!.url.searchParams.get('gscoord')).toBe('35.02|135.67');
  const before = calls.length;
  await client.landmark({ name: 'tenryuji', ...at, language: 'zh-Hans' });
  expect(calls).toHaveLength(before);

  expect(await client.landmark({ name: 'Lunch near Tenryu-ji', ...at })).toBeNull();
  // Without an article there is nothing to show.
  expect(await client.landmark({ name: 'Hidden shrine', ...at })).toBeNull();
});

it('leaves out a photo whose license asks for more than credit', async () => {
  const { transport } = stand(wiki('Fair use'));
  const { client } = await fixture({ version: 1, world: { landmarks: wikimedia(transport) } });
  const found = await client.landmark({ name: '天龍寺', latitude: 35.0158, longitude: 135.6741 });
  expect(found?.photo).toBeUndefined();
  expect(found?.summary?.url).toContain('https://en.wikipedia.org/');
});

it('works without sources and does not log what was asked', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { transport } = stand(() => ({ status: 403, body: { errors: ['Rate Limit Exceeded'] } }));
  const { client, app } = await fixture(
    { version: 1, world: { photos: unsplash('secret-key', transport) } },
    { TUPA_WEATHER: 'off', TUPA_LANDMARKS: 'off', TUPA_RATES: 'off' },
  );
  expect(await client.world()).toEqual({
    photos: true,
    places: false,
    weather: false,
    weatherDays: false,
    landmarks: false,
    rates: false,
    flights: false,
    pages: false,
  });
  await expect(client.places({ q: 'Kyoto' })).rejects.toMatchObject({ status: 404 });
  await expect(client.photos('Kyoto')).rejects.toMatchObject({ status: 503 });
  expect(log.mock.calls.flat().join()).not.toMatch(/Kyoto|secret-key/);
  expect((await app.request('/v1/world')).status).toBe(401);
  log.mockRestore();
});

it('refuses half a key', () => {
  expect(() => worldFromEnvironment({ TUPA_APPLE_TEAM_ID: 'TEAM' })).toThrow(
    'incomplete_apple_maps_key',
  );
});

it('gives the rate of each day and asks once', async () => {
  const { calls, transport } = stand(() => ({
    body: [
      { date: '2026-12-02', base: 'TWD', quote: 'VND', rate: 787.25 },
      { date: '2026-12-01', base: 'TWD', quote: 'VND', rate: 786.67 },
    ],
  }));
  const { client } = await fixture({ version: 1, world: { rates: frankfurter(transport) } });
  const query = { from: 'TWD', to: 'VND', start: '2026-12-01', end: '2026-12-02' };
  expect((await client.rates(query)).days).toEqual([
    { day: '2026-12-01', rate: 786.67 },
    { day: '2026-12-02', rate: 787.25 },
  ]);
  await client.rates(query);
  expect(calls.map(({ url }) => url.search)).toEqual([
    '?base=TWD&quotes=VND&from=2026-12-01&to=2026-12-02',
  ]);
  await expect(client.rates({ ...query, to: 'TWD' })).rejects.toThrow();
});

it('finds the legs of a flight that leave on a day', async () => {
  const airport = (iata: string, municipalityName: string, timeZone: string) => ({
    iata,
    name: `${municipalityName} Airport`,
    municipalityName,
    location: { lat: 35.55, lon: 139.78 },
    timeZone,
  });
  const leg = (leaves: string, lands: string) => ({
    number: 'NH 106',
    status: 'Expected',
    airline: { name: 'All Nippon', iata: 'NH' },
    departure: {
      airport: airport('HND', 'Tokyo', 'Asia/Tokyo'),
      scheduledTime: { utc: '', local: leaves },
      terminal: '3',
    },
    arrival: {
      airport: airport('LAX', 'Los Angeles', 'America/Los_Angeles'),
      scheduledTime: { utc: '', local: lands },
    },
  });
  const { calls, transport } = stand(({ pathname }) =>
    pathname.includes('NH106')
      ? {
          body: [
            leg('2026-12-22 22:55+09:00', '2026-12-22 15:50-08:00'),
            leg('2026-12-21 22:55+09:00', '2026-12-21 15:50-08:00'),
            { number: 'NH 106' },
          ],
        }
      : { status: 404, body: {} },
  );
  const { client } = await fixture({
    version: 1,
    world: { flights: aeroDataBox('KEY', transport) },
  });
  const { items, source } = await client.flights('nh 106', '2026-12-22');
  expect(source).toBe('AeroDataBox');
  expect(items).toEqual([
    {
      number: 'NH 106',
      airline: 'All Nippon',
      from: {
        airport: 'Tokyo Airport',
        code: 'HND',
        city: 'Tokyo',
        latitude: 35.55,
        longitude: 139.78,
        timeZone: 'Asia/Tokyo',
        day: '2026-12-22',
        time: '22:55',
        terminal: '3',
      },
      to: expect.objectContaining({ code: 'LAX', day: '2026-12-22', time: '15:50' }),
    },
  ]);
  await client.flights('NH106', '2026-12-22');
  expect(calls).toHaveLength(1);
  expect(calls[0]!.headers.get('x-api-market-key')).toBe('KEY');
  expect((await client.flights('ZZ 1', '2026-12-22')).items).toEqual([]);
  await expect(client.flights('to Tokyo', '2026-12-22')).rejects.toMatchObject({ status: 400 });
});
