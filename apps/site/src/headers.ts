/** What every answer of tupa.one says. `scripts/site.mjs` writes it down for the files, too. */
export const HEADERS = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self'",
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
/** The home page fetches its own films. The other pages keep the rule that nothing may connect. */
export const HOME_POLICY = HEADERS['Content-Security-Policy'].replace(
  "connect-src 'none'",
  "connect-src 'self'",
);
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

/** For every page but the home page, right at its start. */
export const NOTHING_CONNECTS = `<meta http-equiv="Content-Security-Policy" content="connect-src 'none'" />`;

/** The same rules for the files that go out without the Worker. */
export const headersFile = () => {
  const list = (headers: Record<string, string>) =>
    Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`);
  return [
    '/*',
    // Two rules for one address would both hold, so the other pages say the stricter part themselves.
    ...list({ ...HEADERS, 'Content-Security-Policy': HOME_POLICY }),
    '/assets/*',
    ...list({ 'Cache-Control': LASTS }),
    '/setup.md',
    '  ! Content-Type',
    ...list({ 'Content-Type': PLAIN }),
    '',
  ].join('\n');
};
