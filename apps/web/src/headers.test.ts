import { describe, expect, it } from 'vite-plus/test';

import { CONTENT_SECURITY_POLICY, headersFor, redirectFor } from './headers';
import worker from './worker';

describe('headersFor', () => {
  it('sends the security headers with every page', () => {
    const headers = headersFor('/i');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Content-Security-Policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(headers['Permissions-Policy']).toContain('geolocation=()');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
  });

  it('allows only the site itself, with no inline scripts and no connections', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self';");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/script-src[^;]*unsafe/);
  });

  it('serves the well-known files as JSON', () => {
    for (const path of [
      '/.well-known/apple-app-site-association',
      '/.well-known/assetlinks.json',
    ]) {
      expect(headersFor(path)['Content-Type']).toBe('application/json');
    }
    expect(headersFor('/privacy')['Content-Type']).toBeUndefined();
  });

  it('caches hashed assets for good', () => {
    expect(headersFor('/assets/i-abc123.js')['Cache-Control']).toContain('immutable');
    expect(headersFor('/')['Cache-Control']).toBeUndefined();
  });
});

describe('redirectFor', () => {
  it('sends www to the apex, keeping the path and query', () => {
    expect(redirectFor(new URL('https://www.tupa.one/i?x=1'))).toBe('https://tupa.one/i?x=1');
  });

  it('leaves the apex alone', () => {
    expect(redirectFor(new URL('https://tupa.one/privacy'))).toBeUndefined();
  });
});

describe('the Worker', () => {
  const assets = {
    fetch: (request: Request) =>
      Promise.resolve(
        new Response(new URL(request.url).pathname, {
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
      ),
  };

  const ctx = { waitUntil: () => undefined };

  it('redirects www permanently', async () => {
    const response = await worker.fetch(
      new Request('https://www.tupa.one/docs'),
      { ASSETS: assets },
      ctx,
    );
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('https://tupa.one/docs');
  });

  it('serves assets with the headers for their path', async () => {
    const response = await worker.fetch(
      new Request('https://tupa.one/.well-known/apple-app-site-association'),
      { ASSETS: assets },
      ctx,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(await response.text()).toBe('/.well-known/apple-app-site-association');
  });
});
