import { readDemo as parseInventory } from './apps/status';
import { HEADERS, LASTS, PLAIN } from './headers';

/*
 * The Worker of tupa.one, `tupa-site`. It serves the built pages. The first Trip app still asks this
 * domain for photos, flights and weather, and iPhones for the file that lets links open that app. The
 * earlier Worker, `tupa-web`, keeps answering those. It holds their keys, and its source is kept
 * outside this repository. Android asks for its own file, assetlinks.json, which is in `public`.
 *
 * Cloudflare hands out most files without asking it, see WORKER_FIRST in headers.ts: each question to a
 * Worker counts, and all sites of an account share what its plan allows in a day.
 */
const EARLIER = /^\/(api|\.well-known(?!\/assetlinks\.json$))\/|^\/(favicon\.svg|icon-512\.png)$/;

interface Answers {
  fetch(request: Request): Promise<Response>;
}
interface Env {
  ASSETS: Answers;
  EARLIER: Answers;
  /** dev.tupa.one, which keeps what scripts/ops/app-status.mjs finds out every hour. */
  STATUS: Answers;
  DEMO: Answers;
}

/** The last answer, for a moment in which dev.tupa.one gives none. */
let lastStatus = '';
const readStatus = async (from: Answers) => {
  try {
    const answer = await from.fetch(
      new Request('https://dev.tupa.one/data/apps.json', { signal: AbortSignal.timeout(2000) }),
    );
    // Written anew, so that nothing in it can end the element around it.
    if (answer.ok) lastStatus = JSON.stringify(await answer.json()).replaceAll('<', '\\u003c');
  } catch {
    // The page says itself that it does not know.
  }
  return lastStatus;
};
// A rollback can remove apps. Never reuse a previous list when the demo is unreachable.
async function readDemo(from: Answers) {
  try {
    const signal = AbortSignal.timeout(2000);
    const get = (path: string) =>
      from.fetch(new Request('https://demo.tupa.one' + path, { signal }));
    const answer = await get('/web-apps.json');
    if (answer.ok) return JSON.stringify(await answer.json()).replaceAll('<', '\\u003c');
    // Older builds list their installed apps in Home, which is not itself in that list.
    if (answer.status === 404) {
      const [index, catalog] = await Promise.all([get('/'), get('/apps.json')]);
      if (!index.ok || !catalog.ok) return '';
      const version = /<meta name="tupa-version" content="([^"]+)"/.exec(await index.text())?.[1];
      const entries: unknown = await catalog.json();
      if (!version || !Array.isArray(entries)) return '';
      const apps = ['home', ...entries.map((item: { path?: unknown }) => item?.path)];
      const data = JSON.stringify({ version, apps }).replaceAll('<', '\\u003c');
      if (parseInventory(data)) return data;
    }
  } catch {
    // A missing inventory leaves the links disabled.
  }
  return '';
}
/** The list of apps, with where each one can be used today. It is data, so no rule about scripts applies. */
const showApps = async (request: Request, env: Env) => {
  const [page, status, demo] = await Promise.all([
    // The page always has another status, so the copy of a browser is never good enough.
    env.ASSETS.fetch(new Request(request.url)),
    readStatus(env.STATUS),
    readDemo(env.DEMO),
  ]);
  if (!page.ok) return page;
  const data = (id: string, value: string) =>
    value && `<script type="application/json" id="${id}">${value}</script>`;
  const html = (await page.text()).replace(
    '</head>',
    () => `${data('status', status)}${data('demo', demo)}</head>`,
  );
  const headers = new Headers(page.headers);
  for (const name of ['ETag', 'Last-Modified', 'Content-Length']) headers.delete(name);
  headers.set('Cache-Control', 'no-cache');
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
};

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.href, 301);
    }
    const { origin, pathname } = url;
    if (EARLIER.test(pathname)) return env.EARLIER.fetch(request);
    // What people type.
    if (pathname === '/setup') return Response.redirect(`${origin}/setup.md`, 302);

    let response = await (pathname === '/apps'
      ? showApps(request, env)
      : env.ASSETS.fetch(request));
    if (response.status === 404) {
      // Not left to Cloudflare, which would let a browser keep this answer for a file that comes later.
      const page = await env.ASSETS.fetch(new Request(`${origin}/404`));
      response = new Response(page.body, { status: 404, headers: page.headers });
    }
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(HEADERS)) headers.set(name, value);
    if (response.ok) {
      if (pathname.startsWith('/assets/')) headers.set('Cache-Control', LASTS);
      if (pathname === '/setup.md') headers.set('Content-Type', PLAIN);
    }
    return new Response(response.body, { status: response.status, headers });
  },
};
