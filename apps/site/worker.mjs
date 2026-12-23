/*
 * The Worker of tupa.one. The earlier website, whose source is kept outside this repository, still
 * serves the guide, the policies, the import links and the services of the first Trip app. This
 * wraps its Worker, so all of that stays as it was. scripts/ops/site.mjs puts this file next to it.
 */
import before from './worker.ts';

export default {
  async fetch(request, env, context) {
    const { origin, pathname } = new URL(request.url);
    if (pathname === '/setup') return Response.redirect(`${origin}/setup.md`, 302);
    const response = await before.fetch(request, env, context);
    if (!response.ok) return response;
    if (pathname === '/setup.md') {
      // Some browsers download Markdown instead of showing it.
      const plain = new Headers(response.headers);
      plain.set('Content-Type', 'text/plain; charset=utf-8');
      return new Response(response.body, { status: response.status, headers: plain });
    }
    if (pathname !== '/') return response;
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
