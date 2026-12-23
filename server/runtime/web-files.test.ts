import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vite-plus/test';
import { webApps } from '../web/apps';
import { localWebFiles } from './web-files';

const root = mkdtempSync(join(tmpdir(), 'tupa-web-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
for (const [file, text] of [
  ['web/index.html', 'home'],
  ['web/trip/index.html', 'trip'],
  ['web/trip/assets/app-1a2b.js', 'code'],
  ['web/.env', 'hidden'],
  ['secret.txt', 'outside'],
] as const) {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), text);
}
const serve = webApps(localWebFiles(join(root, 'web')));
const get = (path: string, init?: RequestInit) =>
  serve(new Request('https://my.example.test' + path, init));

it('opens the app that owns a path', async () => {
  for (const [path, text] of [
    ['/', 'home'],
    ['/connect?client_id=1', 'home'],
    ['/trip/', 'trip'],
    ['/trip/plans/2026/', 'trip'],
    ['/trip/plans/2026', 'trip'],
    ['/trip/assets/app-1a2b.js', 'code'],
  ] as const)
    expect(await (await get(path))?.text(), path).toBe(text);
  const redirect = await get('/trip?from=mail');
  expect([redirect?.status, redirect?.headers.get('Location')]).toEqual([308, '/trip/?from=mail']);
});

it('leaves the API, missing files and unsafe paths alone', async () => {
  for (const path of [
    '/v1/records',
    '/v1',
    '/mcp',
    '/oauth/token',
    '/health',
    '/openapi.json',
    '/download/abc',
    '/.well-known/oauth-authorization-server',
    '/trip/assets/missing.js',
    '/.env',
    '/%2e%2e/secret.txt',
    '/trip/..%2f..%2fsecret.txt',
    '/trip/%5c..%5csecret.txt',
  ])
    expect(await get(path), path).toBeUndefined();
  expect(await get('/trip/', { method: 'POST' })).toBeUndefined();
});

it('protects pages from framing and revalidates everything without a hash', async () => {
  const page = await get('/trip/');
  expect(page?.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'none'");
  expect(page?.headers.get('Cache-Control')).toBe('no-cache, no-transform');
  expect(page?.headers.get('Content-Type')).toContain('text/html');
  const etag = page!.headers.get('ETag')!;
  expect((await get('/trip/', { headers: { 'If-None-Match': etag } }))?.status).toBe(304);
  const code = await get('/trip/assets/app-1a2b.js');
  expect(code?.headers.get('Cache-Control')).toContain('immutable');
});
