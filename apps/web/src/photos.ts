// Cover photos for Tupa Trip, from Unsplash. The app asks here, not Unsplash,
// so the access key stays on the server and everyone shares one answer per
// place: a search for "kyoto" reaches Unsplash at most once a day in each
// Cloudflare location. Photos themselves load from Unsplash, as its API
// guidelines require. Nothing is logged or stored beyond the cache.

/** Where the app asks. */
export const PHOTOS_PATH = '/api/photos';

/** How long one place's photos are kept: a day. */
const CACHE_SECONDS = 24 * 60 * 60;
const UNSPLASH = 'https://api.unsplash.com';
const REFERRAL = 'utm_source=tupa_trip&utm_medium=referral';
const MAX_QUERY = 80;
const PER_PAGE = 12;

/** The Workers rate limiting binding. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The part of the Workers cache this uses. */
export interface PhotoCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface PhotosEnv {
  /** Unsplash access key, a Worker secret. Without it, photo search is off. */
  UNSPLASH_ACCESS_KEY?: string;
  /** Limits how often one address may ask, so nobody can spend the shared quota. */
  PHOTO_LIMIT?: RateLimiter;
}

export interface PhotosDeps {
  readonly fetch: typeof fetch;
  readonly cache: PhotoCache | undefined;
  /** Keeps the cache write going after the answer is sent. */
  readonly waitUntil: (work: Promise<unknown>) => void;
}

/** One photo, with what the app needs to show and credit it. */
export type Photo = {
  readonly id: string;
  /** The raw image URL; the app adds its size. */
  readonly url: string;
  readonly thumb: string;
  readonly color: string | null;
  readonly blurhash: string | null;
  readonly width: number;
  readonly height: number;
  readonly author: string;
  readonly authorUrl: string;
  readonly pageUrl: string;
};

/** Answers /api/photos/*, or undefined for any other path. */
export async function handlePhotos(
  request: Request,
  env: PhotosEnv,
  deps: PhotosDeps,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname !== PHOTOS_PATH && !url.pathname.startsWith(`${PHOTOS_PATH}/`)) {
    return undefined;
  }
  const route = url.pathname.slice(PHOTOS_PATH.length);
  const key = env.UNSPLASH_ACCESS_KEY;
  if (key === undefined || key === '') return json({ error: 'off' }, 503);

  if (route === '/search' && request.method === 'GET') {
    const query = normalizeQuery(url.searchParams.get('query') ?? '');
    if (query === undefined) return json({ error: 'query' }, 400);
    const cacheKey = new Request(
      `${url.origin}${PHOTOS_PATH}/search?query=${encodeURIComponent(query)}`,
    );
    const cached = await deps.cache?.match(cacheKey);
    if (cached !== undefined) return cached;
    if (!(await allowed(request, env))) return json({ error: 'busy' }, 429);
    const found = await search(query, key, deps.fetch);
    if (found === undefined) return json({ error: 'upstream' }, 502);
    const response = json({ photos: found }, 200, CACHE_SECONDS);
    if (deps.cache !== undefined) deps.waitUntil(deps.cache.put(cacheKey, response.clone()));
    return response;
  }

  if (route === '/download' && request.method === 'POST') {
    const id = url.searchParams.get('id') ?? '';
    if (!/^[\w-]{1,40}$/.test(id)) return json({ error: 'id' }, 400);
    if (!(await allowed(request, env))) return json({ error: 'busy' }, 429);
    // Unsplash counts a download when a photo is chosen; the answer is not needed.
    deps.waitUntil(
      deps
        .fetch(`${UNSPLASH}/photos/${id}/download`, { headers: unsplashHeaders(key) })
        .catch(() => undefined),
    );
    return new Response(null, { status: 204 });
  }

  return json({ error: 'not found' }, 404);
}

/** One spelling per place, so "Kyoto ", "kyoto" and "KYOTO" share an answer. */
export function normalizeQuery(text: string): string | undefined {
  const query = text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return query === '' || query.length > MAX_QUERY ? undefined : query;
}

/** Unsplash's answer, cut down to what the app shows. */
export function toPhotos(body: unknown): readonly Photo[] {
  const results = (body as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((item: UnsplashPhoto): Photo[] => {
    const raw = item.urls?.raw;
    const author = item.user?.name;
    const authorUrl = item.user?.links?.html;
    const pageUrl = item.links?.html;
    if (!raw || !author || !authorUrl || !pageUrl) return [];
    return [
      {
        id: item.id,
        url: raw,
        thumb: item.urls?.small ?? raw,
        color: item.color ?? null,
        blurhash: item.blur_hash ?? null,
        width: item.width ?? 0,
        height: item.height ?? 0,
        author,
        authorUrl: withReferral(authorUrl),
        pageUrl: withReferral(pageUrl),
      },
    ];
  });
}

type UnsplashPhoto = {
  readonly id: string;
  readonly color?: string;
  readonly blur_hash?: string;
  readonly width?: number;
  readonly height?: number;
  readonly urls?: { readonly raw?: string; readonly small?: string };
  readonly links?: { readonly html?: string };
  readonly user?: { readonly name?: string; readonly links?: { readonly html?: string } };
};

async function search(
  query: string,
  key: string,
  fetcher: typeof fetch,
): Promise<readonly Photo[] | undefined> {
  const params = new URLSearchParams({
    query,
    orientation: 'portrait',
    content_filter: 'high',
    per_page: String(PER_PAGE),
  });
  try {
    const response = await fetcher(`${UNSPLASH}/search/photos?${params}`, {
      headers: unsplashHeaders(key),
    });
    if (!response.ok) return undefined;
    return toPhotos(await response.json());
  } catch {
    return undefined;
  }
}

async function allowed(request: Request, env: PhotosEnv): Promise<boolean> {
  if (env.PHOTO_LIMIT === undefined) return true;
  const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  return (await env.PHOTO_LIMIT.limit({ key: address })).success;
}

function unsplashHeaders(key: string): Record<string, string> {
  return { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' };
}

function withReferral(link: string): string {
  return `${link}${link.includes('?') ? '&' : '?'}${REFERRAL}`;
}

function json(body: unknown, status: number, maxAge = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge > 0 ? `public, max-age=${maxAge}` : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
