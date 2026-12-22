/*
 * The Worker of tupa.one. The earlier website, on the `archive` branch in apps/web, still serves the
 * guide, the policies, the import links and the services of the first Trip app. This wraps its
 * Worker, so all of that stays as it was. scripts/ops/site.mjs puts this file next to it.
 */
import before from './worker.ts';

export default {
  async fetch(request, env, context) {
    const response = await before.fetch(request, env, context);
    if (new URL(request.url).pathname !== '/' || !response.ok) return response;
    // The home page fetches its own films. The other pages keep the rule that nothing may connect.
    const headers = new Headers(response.headers);
    const policy = headers.get('Content-Security-Policy');
    if (policy)
      headers.set(
        'Content-Security-Policy',
        policy.replace("connect-src 'none'", "connect-src 'self'"),
      );
    return new Response(response.body, { status: response.status, headers });
  },
};
