// The site's Worker. It serves the static files Vite builds, redirects www to
// the apex, adds security headers, and answers the app's cover photo searches
// (src/photos.ts), flight lookups (src/flights.ts) and the weather at a
// destination (src/weather.ts). It logs nothing; the only state is what
// those cache.

import { headersFor, redirectFor } from './headers';
import { handleFlights, type FlightsEnv } from './flights';
import { handlePhotos, type PhotoCache, type PhotosEnv } from './photos';
import { handleWeather, type WeatherEnv } from './weather';

export interface Env extends PhotosEnv, FlightsEnv, WeatherEnv {
  /** The static assets binding from wrangler.jsonc. */
  ASSETS: { fetch(request: Request): Promise<Response> };
}

interface Context {
  waitUntil(work: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    const url = new URL(request.url);
    const redirect = redirectFor(url);
    if (redirect !== undefined) {
      return new Response(null, { status: 301, headers: { Location: redirect } });
    }
    const deps = {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
      cache: (globalThis as { caches?: { default?: PhotoCache } }).caches?.default,
      waitUntil: (work: Promise<unknown>) => ctx.waitUntil(work),
    };
    const api =
      (await handlePhotos(request, env, deps)) ??
      (await handleFlights(request, env, deps)) ??
      (await handleWeather(request, env, deps));
    if (api !== undefined) return api;
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(headersFor(url.pathname))) {
      headers.set(name, value);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
