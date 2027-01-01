import { observed, serviceResult } from '../core/health';
import {
  worldFlightQuery,
  type WorldFlights,
  type WorldLandmark,
  worldLandmarkQuery,
  worldPageQuery,
  type WorldPhoto,
  worldPhotoQuery,
  worldPhotoUse,
  type WorldPlace,
  worldPlaceQuery,
  worldRateQuery,
  type WorldRates,
  type WorldWeather,
  type WorldWeatherDays,
  worldWeatherDaysQuery,
  worldWeatherQuery,
} from '@tupa/schemas/world';
import { json } from '../api/request';
import type { CloudApp } from '../api/types';
import { rateLimit } from '../auth/credentials';
import { Failure, requireThat, type Platform } from '../core/platform';
import { PageError, SourceError } from './contracts';

const MINUTE = 60_000;

// A page is not a successful read until the body ends. An address-specific
// refusal, an oversized document or a cancelled download says nothing about
// whether the provider works. Keep the stream under the caller's backpressure.
function pageFailure(platform: Platform, error: unknown) {
  if (!(error instanceof PageError) || error.problem === 'page_unreachable')
    serviceResult(platform, 'pages', false);
}

function pageBody(platform: Platform, body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  let cancelled = false;
  return new ReadableStream<Uint8Array>({
    async pull(out) {
      try {
        const result = await reader.read();
        if (cancelled) return;
        if (result.done) {
          serviceResult(platform, 'pages', true);
          out.close();
        } else out.enqueue(result.value);
      } catch (error) {
        if (cancelled) return;
        pageFailure(platform, error);
        out.error(error);
      }
    },
    cancel(reason) {
      cancelled = true;
      return reader.cancel(reason);
    },
  });
}

/** Remembers answers in memory for a while, and shares one request between simultaneous callers. */
class Recent<T> {
  private readonly items = new Map<string, { value: Promise<T>; until: number }>();
  constructor(
    private readonly keep: number,
    private readonly size = 500,
  ) {}
  get(key: string, read: () => Promise<T>) {
    const now = Date.now();
    const known = this.items.get(key);
    if (known && known.until > now) return known.value;
    const value = read();
    this.items.delete(key);
    this.items.set(key, { value, until: now + this.keep });
    if (this.items.size > this.size) this.items.delete(this.items.keys().next().value!);
    // A failure is not an answer.
    value.catch(() => this.items.get(key)?.value === value && this.items.delete(key));
    return value;
  }
}

/** Says that a source had no answer without saying what was asked. */
async function answer<T>(source: string, read: Promise<T>) {
  try {
    return await read;
  } catch (error) {
    const status = error instanceof SourceError ? error.status : undefined;
    console.error(JSON.stringify({ event: 'world_source_failed', source, status }));
    throw new Failure(503, 'world_source_unavailable');
  }
}

/**
 * Photos, places, weather, sights, rates and flights for apps. The server asks for them, so a key never reaches a client
 * and the source never learns who asked.
 */
export function worldRoutes(app: CloudApp, platform: Platform) {
  const { photos, places, weather, landmarks, rates, flights, pages } = platform.world ?? {};
  const photosFor = new Recent<WorldPhoto[]>(24 * 60 * MINUTE);
  const placesFor = new Recent<WorldPlace[]>(10 * MINUTE);
  const weatherAt = new Recent<WorldWeather>(30 * MINUTE);
  const weatherOn = new Recent<WorldWeatherDays>(24 * 60 * MINUTE);

  const ratesFor = new Recent<WorldRates>(6 * 60 * MINUTE);
  const flightsOn = new Recent<WorldFlights>(60 * MINUTE);
  const landmarkAt = new Recent<WorldLandmark | null>(24 * 60 * MINUTE, 2000);

  app.get('/v1/world', (c) =>
    c.json({
      photos: !!photos,
      places: !!places,
      weather: !!weather,
      weatherDays: !!weather?.days,
      landmarks: !!landmarks,
      rates: !!rates,
      flights: !!flights,
      pages: !!pages,
    }),
  );
  app.get('/v1/world/photos', async (c) => {
    requireThat(photos, 404, 'world_source_missing');
    const { q } = worldPhotoQuery.parse(c.req.query());
    await rateLimit(platform, 'world-photos', c.get('principal').user, 60);
    const key = q.toLowerCase();
    return c.json({
      items: await answer(
        'photos',
        photosFor.get(key, () => observed(platform, 'photos', () => photos.search(q))),
      ),
    });
  });
  app.post('/v1/world/photos/used', async (c) => {
    requireThat(photos, 404, 'world_source_missing');
    const { id } = worldPhotoUse.parse(await json(c));
    await rateLimit(platform, 'world-photos', c.get('principal').user, 60);
    if (photos.used) await answer('photos', photos.used(id));
    return c.json({ ok: true });
  });
  app.get('/v1/world/places', async (c) => {
    requireThat(places, 404, 'world_source_missing');
    const asked = worldPlaceQuery.parse(c.req.query());
    await rateLimit(platform, 'world-places', c.get('principal').user, 400);
    const round = (value: number | undefined) =>
      value === undefined ? undefined : Math.round(value * 10) / 10;
    const query = {
      ...asked,
      latitude: round(asked.latitude),
      longitude: round(asked.longitude),
    };
    const key = JSON.stringify([
      query.q.toLowerCase(),
      query.language,
      query.latitude,
      query.longitude,
    ]);
    return c.json({
      items: await answer(
        'places',
        placesFor.get(key, () => observed(platform, 'places', () => places.search(query))),
      ),
    });
  });
  app.get('/v1/world/weather', async (c) => {
    requireThat(weather, 404, 'world_source_missing');
    const asked = worldWeatherQuery.parse(c.req.query());
    await rateLimit(platform, 'world-weather', c.get('principal').user, 240);
    // About ten kilometres. Enough for the weather, and too coarse to point at a hotel.
    const [latitude, longitude] = [asked.latitude, asked.longitude].map(
      (value) => Math.round(value * 10) / 10,
    ) as [number, number];
    const key = `${latitude},${longitude}`;
    return c.json(
      await answer(
        'weather',
        weatherAt.get(key, () =>
          observed(platform, 'weather', () => weather.at(latitude, longitude)),
        ),
      ),
    );
  });
  app.get('/v1/world/weather/days', async (c) => {
    requireThat(weather?.days, 404, 'world_source_missing');
    const { start, end, ...asked } = worldWeatherDaysQuery.parse(c.req.query());
    await rateLimit(platform, 'world-weather', c.get('principal').user, 240);
    const [latitude, longitude] = [asked.latitude, asked.longitude].map(
      (value) => Math.round(value * 10) / 10,
    ) as [number, number];
    const key = [latitude, longitude, start, end].join('/');
    return c.json(
      await answer(
        'weather',
        weatherOn.get(key, () =>
          observed(platform, 'weather', () => weather.days!(latitude, longitude, start, end)),
        ),
      ),
    );
  });
  app.get('/v1/world/rates', async (c) => {
    requireThat(rates, 404, 'world_source_missing');
    const query = worldRateQuery.parse(c.req.query());
    await rateLimit(platform, 'world-rates', c.get('principal').user, 240);
    const { from, to, start, end } = query;
    return c.json(
      await answer(
        'rates',
        ratesFor.get([from, to, start, end].join('/'), () =>
          observed(platform, 'rates', () => rates.between(query)),
        ),
      ),
    );
  });
  app.get('/v1/world/flights', async (c) => {
    requireThat(flights, 404, 'world_source_missing');
    const query = worldFlightQuery.parse(c.req.query());
    // Each question costs the owner of the key.
    await rateLimit(platform, 'world-flights', c.get('principal').user, 40);
    return c.json(
      await answer(
        'flights',
        flightsOn.get(`${query.number}/${query.day}`, () =>
          observed(platform, 'flights', () => flights.find(query)),
        ),
      ),
    );
  });
  // The address is in the body, because a proxy writes down the addresses that it passes on.
  app.post('/v1/world/page', async (c) => {
    requireThat(pages, 404, 'world_source_missing');
    const query = worldPageQuery.parse(await json(c));
    // An article may bring forty pictures, and someone may bring a long list of articles.
    await rateLimit(platform, 'world-pages', c.get('principal').user, 2000);
    try {
      const { url, type, body } = await pages.read(query);
      return new Response(pageBody(platform, body), {
        headers: {
          // It comes from a stranger, so a browser must never open it as a page of this server.
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cache-Control': 'no-store',
          'X-Page-Url': encodeURI(url),
          'X-Page-Type': type.replace(/[^\x20-\x7e]/g, '').slice(0, 200),
        },
      });
    } catch (error) {
      pageFailure(platform, error);
      if (error instanceof PageError) throw new Failure(422, error.problem);
      throw error;
    }
  });
  app.get('/v1/world/landmark', async (c) => {
    requireThat(landmarks, 404, 'world_source_missing');
    const asked = worldLandmarkQuery.parse(c.req.query());
    await rateLimit(platform, 'world-landmark', c.get('principal').user, 400);
    // About one kilometre, which the source allows for.
    const [latitude, longitude] = [asked.latitude, asked.longitude].map(
      (value) => Math.round(value * 100) / 100,
    ) as [number, number];
    const query = { ...asked, latitude, longitude };
    const key = JSON.stringify([asked.name.toLowerCase(), asked.language, latitude, longitude]);
    return c.json({
      item: await answer(
        'landmarks',
        landmarkAt.get(key, () => observed(platform, 'landmarks', () => landmarks.find(query))),
      ),
    });
  });
}
