// Response headers for every file the site serves. The Worker adds them,
// because Cloudflare applies `_headers` only to assets it serves without
// running the Worker, and this Worker runs first to redirect www.

/**
 * Only the site's own files, and no inline scripts: every script is a file.
 * Styles may also be inline, and images data: or blob: URLs, because the
 * Liquid Glass components (src/islands) set their own styles and paint the
 * page behind the glass into an image. Nothing may connect anywhere, so a page
 * cannot send a link's contents off, and no other site may frame these pages.
 */
export const CONTENT_SECURITY_POLICY = [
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
].join('; ');

/** Browser features the site never uses, turned off. */
export const PERMISSIONS_POLICY = [
  'accelerometer',
  'autoplay',
  'browsing-topics',
  'camera',
  'display-capture',
  'encrypted-media',
  'fullscreen',
  'geolocation',
  'gyroscope',
  'hid',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'publickey-credentials-get',
  'screen-wake-lock',
  'serial',
  'usb',
  'xr-spatial-tracking',
]
  .map((feature) => `${feature}=()`)
  .join(', ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  // Import links carry a trip in the fragment. Browsers never send fragments
  // in Referer, and this makes sure no part of the URL leaves with a click.
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': PERMISSIONS_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};

/** Files Apple and Android fetch, which have no extension or need an exact type. */
const WELL_KNOWN_JSON = new Set([
  '/.well-known/apple-app-site-association',
  '/.well-known/assetlinks.json',
]);

/** Headers for a path, on top of what the asset server sends. */
export function headersFor(pathname: string): Record<string, string> {
  const headers: Record<string, string> = { ...SECURITY_HEADERS };
  if (WELL_KNOWN_JSON.has(pathname)) {
    headers['Content-Type'] = 'application/json';
    // Apple's CDN caches the file; a day keeps changes from taking long.
    headers['Cache-Control'] = 'public, max-age=86400';
  } else if (pathname.startsWith('/assets/')) {
    // Vite puts a content hash in every file name under /assets.
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  }
  return headers;
}

/**
 * Where a request should go instead, or undefined to serve it: `www.` hosts
 * go to the apex, keeping the path and query. Browsers keep the fragment
 * across the redirect themselves.
 */
export function redirectFor(url: URL): string | undefined {
  if (!url.hostname.startsWith('www.')) return undefined;
  const target = new URL(url.href);
  target.hostname = url.hostname.slice('www.'.length);
  target.protocol = 'https:';
  target.port = '';
  return target.href;
}
