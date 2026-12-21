import { Hono } from 'hono';
import type { CloudApp } from '../api/types';

// Forward only the guest surface, even when the caller presents a valid owner token.
export function guestListener(app: CloudApp) {
  const gate = new Hono();
  gate.all('*', (c) => {
    const { path, method } = c.req;
    const publicPage = method === 'GET' && path === '/share';
    const claim = method === 'POST' && path === '/v1/shares/claim';
    const guest = /^Bearer guest_[a-f0-9]{64}$/.test(c.req.header('Authorization') ?? '');
    const proof = method === 'POST' && /^\/v1\/shared\/bindings\/[0-9a-f-]+\/prove$/.test(path);
    const api =
      /^\/v1\/(shared|records(\/[0-9a-f-]+(\/related)?)?|search|timeline|sync(\/watch)?|assets\/[0-9a-f]{64})$/.test(
        path,
      );
    if (publicPage || claim || (guest && (api || proof))) return app.fetch(c.req.raw);
    return c.notFound();
  });
  return gate;
}
