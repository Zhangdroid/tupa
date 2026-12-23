import { z } from 'zod';
import { type PhotoSource, readJson } from './contracts';

const found = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      width: z.int(),
      height: z.int(),
      color: z.string().nullish(),
      alt_description: z.string().nullish(),
      urls: z.object({ raw: z.string() }),
      links: z.object({ html: z.string() }),
      user: z.object({ name: z.string(), links: z.object({ html: z.string() }) }),
    }),
  ),
});
/** Unsplash asks for these on every link back to it. */
const credited = (address: string) => {
  const url = new URL(address);
  url.searchParams.set('utm_source', 'tupa');
  url.searchParams.set('utm_medium', 'referral');
  return url.href;
};

/** Pictures load from Unsplash itself, as its guidelines require. Only searches use up the quota. */
export function unsplash(key: string, transport: typeof fetch = fetch): PhotoSource {
  const headers = { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' };
  return {
    name: 'Unsplash',
    async search(query) {
      const url = new URL('https://api.unsplash.com/search/photos');
      url.search = new URLSearchParams({
        query,
        // Wide and tall together: the best photo of a place is often a tall one.
        per_page: '24',
        content_filter: 'high',
      }).toString();
      const { results } = found.parse(await readJson(transport, url, headers));
      return results.map((photo) => ({
        id: photo.id,
        url: photo.urls.raw,
        width: photo.width,
        height: photo.height,
        color: photo.color ?? '#33413b',
        ...(photo.alt_description ? { alt: photo.alt_description } : {}),
        author: photo.user.name,
        authorUrl: credited(photo.user.links.html),
        source: 'Unsplash',
        sourceUrl: credited(photo.links.html),
      }));
    },
    async used(id) {
      const path = `/photos/${encodeURIComponent(id)}/download`;
      await readJson(transport, new URL(path, 'https://api.unsplash.com'), headers);
    },
  };
}
