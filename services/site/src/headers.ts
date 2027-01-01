import { COUNTS } from '@tupa/counts';

/** What every answer of tupa.one says. `scripts/deploy/site.mjs` writes it down for the files, too. */
export const HEADERS = {
  'Content-Security-Policy': [
    "default-src 'none'",
    // Cloudflare adds its own script for visits to every page, see "What is counted" in README.md.
    "script-src 'self' https://static.cloudflareinsights.com/beacon.min.js/",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    'media-src blob:',
    "font-src 'self'",
    "manifest-src 'self'",
    // The films of the home page, the visits that Cloudflare counts, and what was pressed.
    `connect-src 'self' ${COUNTS}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  // An import link carries a trip behind the #. No part of an address leaves with a click.
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': [
    ...['accelerometer', 'browsing-topics', 'camera', 'display-capture'],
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
/** The build puts a hash of the content into every name in `assets`. */
export const LASTS = 'public, max-age=31536000, immutable';
/** Some browsers download Markdown instead of showing it. */
export const PLAIN = 'text/plain; charset=utf-8';
/** What the Worker answers. Cloudflare hands out everything else by itself, which costs no request. */
export const WORKER_FIRST = [
  '/api/*',
  '/.well-known/*',
  '/favicon.svg',
  '/icon-512.png',
  '/setup',
  '/apps',
];

/**
 * Right at the start of the page for import links. Its address holds a trip, so nothing there may send
 * anything, and no script from elsewhere may run.
 */
export const NOTHING_LEAVES = `<meta http-equiv="Content-Security-Policy" content="script-src 'self'; connect-src 'none'" />`;

/** The same rules for the files that go out without the Worker. */
export const headersFile = () => {
  const list = (headers: Record<string, string>) =>
    Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`);
  return [
    '/*',
    ...list(HEADERS),
    '/assets/*',
    ...list({ 'Cache-Control': LASTS }),
    '/setup.md',
    '  ! Content-Type',
    ...list({ 'Content-Type': PLAIN }),
    '',
  ].join('\n');
};
