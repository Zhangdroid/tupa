/*
 * The Worker of tupa.one, `tupa-site`. It serves the built pages. The first Trip app still asks this
 * domain for photos, flights and weather, and phones for the files that let links open that app. The
 * earlier Worker, `tupa-web`, keeps answering those. It holds their keys, and its source is kept
 * outside this repository.
 */
const HEADERS = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "manifest-src 'self'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  // An import link carries a trip behind the #. No part of an address leaves with a click.
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': [
    ...['accelerometer', 'autoplay', 'browsing-topics', 'camera', 'display-capture'],
    ...['encrypted-media', 'fullscreen', 'geolocation', 'gyroscope', 'hid', 'magnetometer'],
    ...['microphone', 'midi', 'payment', 'publickey-credentials-get', 'screen-wake-lock'],
    ...['serial', 'usb', 'xr-spatial-tracking'],
  ]
    .map((feature) => `${feature}=()`)
    .join(', '),
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};
const EARLIER = /^\/(api|\.well-known)\/|^\/(favicon\.svg|icon-512\.png)$/;

interface Answers {
  fetch(request: Request): Promise<Response>;
}
interface Env {
  ASSETS: Answers;
  EARLIER: Answers;
  /** dev.tupa.one, which keeps what scripts/ops/app-status.mjs finds out every hour. */
  STATUS: Answers;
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
/** The list of apps, with where each one can be used today. It is data, so no rule about scripts applies. */
const showApps = async (request: Request, env: Env) => {
  const [page, status] = await Promise.all([
    // The page always has another status, so the copy of a browser is never good enough.
    env.ASSETS.fetch(new Request(request.url)),
    readStatus(env.STATUS),
  ]);
  if (!page.ok || !status) return page;
  const html = (await page.text()).replace(
    '</head>',
    () => `<script type="application/json" id="status">${status}</script></head>`,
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
    // What people type, or shorten a link to.
    if (pathname === '/install') return Response.redirect(`${origin}/docs/install`, 302);
    if (pathname === '/setup') return Response.redirect(`${origin}/setup.md`, 302);

    const response = await (pathname === '/apps'
      ? showApps(request, env)
      : env.ASSETS.fetch(request));
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(HEADERS)) headers.set(name, value);
    if (response.ok) {
      // The build puts a hash of the content into every name in there.
      if (pathname.startsWith('/assets/'))
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      // Some browsers download Markdown instead of showing it.
      if (pathname === '/setup.md') headers.set('Content-Type', 'text/plain; charset=utf-8');
      // The home page fetches its own films. The other pages keep the rule that nothing may connect.
      if (pathname === '/')
        headers.set(
          'Content-Security-Policy',
          HEADERS['Content-Security-Policy'].replace("connect-src 'none'", "connect-src 'self'"),
        );
    }
    return new Response(response.body, { status: response.status, headers });
  },
};
