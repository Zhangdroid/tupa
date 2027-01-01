import type { WorldPageProblem, WorldPageQuery } from '@tupa/schemas/world';
import { isPublicAddress } from './addresses';
import { PageError, type PageSource } from './contracts';

/** What each kind may be and how large. A long article has far less, and a photo is made smaller later. */
const kinds = {
  page: {
    accept: 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.5',
    type: /^(?:text\/html|application\/xhtml\+xml|text\/plain|text\/markdown)\b/i,
    most: 6 * 1024 * 1024,
  },
  picture: {
    accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.5',
    type: /^(?:image\/|application\/octet-stream|binary\/octet-stream)/i,
    most: 12 * 1024 * 1024,
  },
} as const;
const redirects = new Set([301, 302, 303, 307, 308]);

const problemOf = (status: number): WorldPageProblem =>
  status === 404 || status === 410
    ? 'page_missing'
    : status >= 500
      ? 'page_unreachable'
      : 'page_closed';

/** Ends a page that is larger than its first lines said. */
function atMost(body: ReadableStream<Uint8Array>, most: number) {
  let size = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(part, out) {
        size += part.byteLength;
        if (size > most) out.error(new PageError('page_too_large'));
        else out.enqueue(part);
      },
    }),
  );
}

/**
 * Fetches a page as someone without an account would see it. It sends no cookie, and nothing about
 * the person or the server. `outside` never follows a redirect, because each address is checked here.
 */
export function webPages(outside: typeof fetch): PageSource {
  return {
    name: 'Web',
    async read({ url: asked, as }: WorldPageQuery) {
      const { accept, type: allowed, most } = kinds[as];
      const signal = AbortSignal.timeout(20_000);
      let url = new URL(asked);
      for (let step = 0; step < 6; step++) {
        if (!isPublicAddress(url)) throw new PageError('page_private');
        url.hash = '';
        let response: Response;
        try {
          response = await outside(url, {
            headers: {
              Accept: accept,
              'Accept-Language': '*',
              'User-Agent': 'Mozilla/5.0 (compatible; self-hosted-reading-list/1.0)',
            },
            redirect: 'manual',
            signal,
          });
        } catch (error) {
          throw error instanceof PageError ? error : new PageError('page_unreachable');
        }
        const { status, headers, body } = response;
        const next = redirects.has(status) ? headers.get('location') : null;
        if (next && URL.canParse(next, url)) {
          await body?.cancel().catch(() => {});
          url = new URL(next, url);
          continue;
        }
        const type = headers.get('content-type') ?? '';
        const problem = !response.ok
          ? problemOf(status)
          : !allowed.test(type)
            ? 'page_wrong_type'
            : Number(headers.get('content-length')) > most
              ? 'page_too_large'
              : !body && 'page_unreachable';
        if (problem || !body) {
          await body?.cancel().catch(() => {});
          throw new PageError(problem || 'page_unreachable');
        }
        return { url: url.href, type, body: atMost(body as ReadableStream<Uint8Array>, most) };
      }
      throw new PageError('page_unreachable');
    },
  };
}
