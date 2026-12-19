import { describe, expect, it, vi } from 'vitest';

import { handlePhotos, normalizeQuery, toPhotos, type PhotoCache } from './photos';

const unsplashBody = {
  results: [
    {
      id: 'abc',
      color: '#c0d0e0',
      blur_hash: 'LKO2',
      width: 3000,
      height: 4000,
      urls: {
        raw: 'https://images.unsplash.com/photo-1?ixid=x',
        small: 'https://images.unsplash.com/s',
      },
      links: { html: 'https://unsplash.com/photos/abc' },
      user: { name: 'Ana', links: { html: 'https://unsplash.com/@ana' } },
    },
    { id: 'broken', urls: {} },
  ],
};

function memoryCache(): PhotoCache & { readonly store: Map<string, Response> } {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (request) => store.get(request.url)?.clone(),
    put: async (request, response) => {
      store.set(request.url, response);
    },
  };
}

function deps(fetcher: typeof fetch, cache = memoryCache()) {
  const pending: Promise<unknown>[] = [];
  return {
    cache,
    pending,
    deps: { fetch: fetcher, cache, waitUntil: (work: Promise<unknown>) => void pending.push(work) },
  };
}

const ok = () =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => Response.json(unsplashBody));

describe('normalizeQuery', () => {
  it('gives one spelling per place', () => {
    expect(normalizeQuery('  Kyoto   Japan ')).toBe('kyoto japan');
    expect(normalizeQuery('')).toBeUndefined();
    expect(normalizeQuery('x'.repeat(81))).toBeUndefined();
  });
});

describe('toPhotos', () => {
  it('keeps what the app shows and credits Unsplash', () => {
    expect(toPhotos(unsplashBody)).toEqual([
      {
        id: 'abc',
        url: 'https://images.unsplash.com/photo-1?ixid=x',
        thumb: 'https://images.unsplash.com/s',
        color: '#c0d0e0',
        blurhash: 'LKO2',
        width: 3000,
        height: 4000,
        author: 'Ana',
        authorUrl: 'https://unsplash.com/@ana?utm_source=tupa_trip&utm_medium=referral',
        pageUrl: 'https://unsplash.com/photos/abc?utm_source=tupa_trip&utm_medium=referral',
      },
    ]);
    expect(toPhotos({})).toEqual([]);
  });
});

describe('handlePhotos', () => {
  const env = { UNSPLASH_ACCESS_KEY: 'key' };

  it('leaves other paths alone', async () => {
    const { deps: d } = deps(ok());
    expect(await handlePhotos(new Request('https://tupa.one/privacy'), env, d)).toBeUndefined();
  });

  it('is off without a key', async () => {
    const { deps: d } = deps(ok());
    const response = await handlePhotos(
      new Request('https://tupa.one/api/photos/search?query=kyoto'),
      {},
      d,
    );
    expect(response?.status).toBe(503);
  });

  it('asks Unsplash once and serves the rest from the cache', async () => {
    const fetcher = ok();
    const { deps: d, pending } = deps(fetcher);
    const first = await handlePhotos(
      new Request('https://tupa.one/api/photos/search?query=Kyoto'),
      env,
      d,
    );
    await Promise.all(pending);
    const second = await handlePhotos(
      new Request('https://tupa.one/api/photos/search?query=%20kyoto'),
      env,
      d,
    );
    expect(first?.status).toBe(200);
    expect(second).toBeDefined();
    const body = (await second!.json()) as { photos: unknown[] };
    expect(body.photos).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const call = fetcher.mock.calls[0];
    expect(call?.[0]).toMatch(/query=kyoto.*orientation=portrait/);
    expect(call?.[1]?.headers).toMatchObject({ Authorization: 'Client-ID key' });
  });

  it('refuses an address that asks too often', async () => {
    const fetcher = ok();
    const { deps: d } = deps(fetcher);
    const limited = { ...env, PHOTO_LIMIT: { limit: async () => ({ success: false }) } };
    const response = await handlePhotos(
      new Request('https://tupa.one/api/photos/search?query=paris'),
      limited,
      d,
    );
    expect(response?.status).toBe(429);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reports a chosen photo to Unsplash', async () => {
    const fetcher = ok();
    const { deps: d, pending } = deps(fetcher);
    const response = await handlePhotos(
      new Request('https://tupa.one/api/photos/download?id=abc', { method: 'POST' }),
      env,
      d,
    );
    await Promise.all(pending);
    expect(response?.status).toBe(204);
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://api.unsplash.com/photos/abc/download');
  });

  it('rejects a bad photo id', async () => {
    const { deps: d } = deps(ok());
    const response = await handlePhotos(
      new Request('https://tupa.one/api/photos/download?id=../x', { method: 'POST' }),
      env,
      d,
    );
    expect(response?.status).toBe(400);
  });
});
