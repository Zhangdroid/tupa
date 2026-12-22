/** Finds one built file by its absolute path, such as `/trip/index.html`. */
export type WebFiles = (path: string, request: Request) => Promise<Response | undefined>;

const api = /^\/(v1|mcp|oauth|download|\.well-known|health|openapi\.json)(\/|$)/;

/**
 * Serves the built web apps next to the API. Each app lives under its own path,
 * so all of them share one origin and therefore one sign-in. A path without a
 * file opens the app that owns it, or the app at the root. Requests that match
 * no app return undefined and go to the API.
 */
export function webApps(files: WebFiles) {
  return async (request: Request): Promise<Response | undefined> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return;
    const url = new URL(request.url);
    const { pathname } = url;
    if (api.test(pathname)) return;
    const segments = pathname.split('/').slice(1);
    // Built files never need escapes or hidden names.
    if (!segments.every((part) => /^[\w@~+,=-][\w@~+,=.-]*$|^$/.test(part))) return;
    if (segments.at(-1)?.includes('.')) return respond(await files(pathname, request), pathname);
    const [app] = segments;
    const shell = app && (await files(`/${app}/index.html`, request));
    // Relative links inside the app need the slash.
    if (shell && segments.length === 1)
      return new Response(null, { status: 308, headers: { Location: `/${app}/${url.search}` } });
    return respond(shell || (await files('/index.html', request)), pathname);
  };
}

function respond(file: Response | undefined, path: string) {
  if (!file) return;
  const headers = new Headers(file.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  // Another site must not be able to disguise an approval or sign-in button.
  headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  // Build tools put a content hash in the names of files under assets.
  headers.set(
    'Cache-Control',
    /\/assets\/[^/]+$/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
  );
  return new Response(file.body, { status: file.status, headers });
}
