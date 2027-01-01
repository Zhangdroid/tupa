import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { outsideFetch } from '../runtime/outside';
import { fixture } from '../runtime/test-installation';
import { isPublicAddress, isPublicIp } from './addresses';
import { worldFromEnvironment } from './config';
import { webPages } from './web-pages';

const html = '<!doctype html><title>Ferries</title><p>They leave at nine.';
/** Answers by address, and remembers which ones were asked. */
function site(pages: Record<string, () => Response>) {
  const asked: string[] = [];
  const sent: Headers[] = [];
  const outside: typeof fetch = async (input, init) => {
    asked.push(String(input as URL));
    sent.push(new Headers(init?.headers));
    return pages[String(input as URL)]?.() ?? new Response('Nothing here', { status: 404 });
  };
  return { asked, sent, outside };
}
const page = (body = html, type = 'text/html; charset=utf-8') =>
  new Response(body, { headers: { 'content-type': type } });
const to = (location: string) => new Response(null, { status: 302, headers: { location } });
const problem = (outside: typeof fetch, url: string, as: 'page' | 'picture' = 'page') =>
  webPages(outside)
    .read({ url, as })
    .then(
      () => 'came',
      (error: Error) => error.message,
    );

describe('addresses', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fe80::1',
    'fe80::1%en0',
    'fd00::1',
    'fd00:ec2::254',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:192.168.0.1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    '2001:0:1::1',
    '2001:db8::1',
    'localhost',
    '1.2.3',
    '1:2:3',
    '',
  ])('%s is private', (address) => expect(isPublicIp(address)).toBe(false));
  it.each(['1.1.1.1', '172.32.0.1', '192.0.66.2', '2606:4700::1111', '::ffff:1.1.1.1'])(
    '%s is public',
    (address) => expect(isPublicIp(address)).toBe(true),
  );
  it.each([
    'http://localhost/',
    'http://localhost./',
    'http://nas/',
    'http://nas.local/',
    'http://metadata.google.internal/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://0177.0.0.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'https://example.com:8787/',
    'https://me:secret@example.com/',
    'ftp://example.com/',
    'file:///etc/passwd',
  ])('%s is not asked', (address) => expect(isPublicAddress(new URL(address))).toBe(false));
  it('allows ordinary pages', () => {
    for (const address of ['https://example.com/a?b=1', 'http://例子.中国/', 'https://1.1.1.1/'])
      expect(isPublicAddress(new URL(address))).toBe(true);
  });
});

describe('a page', () => {
  it('comes with its last address, for someone who is signed in', async () => {
    const { outside, sent } = site({
      'https://example.com/short': () => to('/ferries#times'),
      'https://example.com/ferries': () => page(),
    });
    const { client } = await fixture({ version: 1, world: { pages: webPages(outside) } });
    expect((await client.world()).pages).toBe(true);
    const found = await client.page('https://example.com/short');
    expect(new TextDecoder().decode(found.body)).toBe(html);
    expect(found).toMatchObject({
      url: 'https://example.com/ferries',
      type: 'text/html; charset=utf-8',
    });
    expect(sent.some((headers) => headers.has('cookie') || headers.has('authorization'))).toBe(
      false,
    );
    await expect(client.page('https://example.com/gone')).rejects.toThrow('page_missing');
    await expect(client.page('http://192.168.1.1/')).rejects.toThrow('page_private');
  });
  it('observes completed reads without saving addresses or fetching another page', async () => {
    const { outside, asked } = site({
      'https://example.com/private-query': () => page(),
      'https://example.com/broken': () =>
        new Response(new ReadableStream({ pull: (out) => out.error(Error('private error')) }), {
          headers: { 'content-type': 'text/html' },
        }),
    });
    const { client } = await fixture({ version: 1, world: { pages: webPages(outside) } });
    const state = async () => {
      const report = await client.checkServer();
      expect(JSON.stringify(report)).not.toMatch(/private|example\.com|Ferries/);
      return report.services.find((s) => s.id === 'pages')?.state;
    };
    expect(await state()).toBe('unknown');
    await expect(client.page('https://example.com/broken')).rejects.toThrow();
    expect(await state()).toBe('failed');
    await client.page('https://example.com/private-query');
    expect(await state()).toBe('ok');
    await expect(client.page('https://example.com/gone')).rejects.toThrow('page_missing');
    expect(await state()).toBe('ok');
    expect(asked).toHaveLength(3);
  });

  it('cancels upstream reads without recording an outcome', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const pages = { read: async () => ({ url: 'https://example.com/', body, type: 'text/html' }) };
    const { app, client } = await fixture({ version: 1, world: { pages } });
    const result = await app.request('/v1/world/page', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${client.credentials.accessToken}`,
      },
      body: JSON.stringify({ url: 'https://example.com/' }),
    });
    expect(result.status).toBe(200);
    await result.body!.cancel();
    expect(cancelled).toBe(true);
    expect((await client.checkServer()).services).toContainEqual({ id: 'pages', state: 'unknown' });
  });

  it('is never opened as a page of this server', async () => {
    const { outside } = site({ 'https://example.com/': () => page() });
    const { app, client } = await fixture({ version: 1, world: { pages: webPages(outside) } });
    const ask = (headers: Record<string, string>) =>
      app.request('/v1/world/page', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ url: 'https://example.com/' }),
      });
    const { headers } = await ask({ Authorization: `Bearer ${client.credentials.accessToken}` });
    expect(headers.get('content-type')).toBe('application/octet-stream');
    expect(headers.get('content-disposition')).toBe('attachment');
    expect((await ask({})).status).toBe(401);
  });
  it('is refused behind a redirect into a private network', async () => {
    const { outside, asked } = site({
      'https://example.com/': () => to('http://169.254.169.254/latest/meta-data/'),
      'https://example.org/': () => to('//localhost/'),
      'https://example.net/': () => to('https://example.net/'),
    });
    expect(await problem(outside, 'https://example.com/')).toBe('page_private');
    expect(await problem(outside, 'https://example.org/')).toBe('page_private');
    expect(asked).toEqual(['https://example.com/', 'https://example.org/']);
    // Round and round.
    expect(await problem(outside, 'https://example.net/')).toBe('page_unreachable');
  });
  it('says why it did not come', async () => {
    const { outside } = site({
      'https://a.example/1': () => new Response('Sign in', { status: 403 }),
      'https://a.example/2': () => new Response('Broken', { status: 503 }),
      'https://a.example/3': () => page('%PDF', 'application/pdf'),
      'https://a.example/4': () => page('x'.repeat(7 * 1024 * 1024)),
    });
    expect(await problem(outside, 'https://a.example/1')).toBe('page_closed');
    expect(await problem(outside, 'https://a.example/2')).toBe('page_unreachable');
    expect(await problem(outside, 'https://a.example/3')).toBe('page_wrong_type');
    expect(await problem(outside, 'https://a.example/3', 'picture')).toBe('page_wrong_type');
    const { body } = await webPages(outside).read({ url: 'https://a.example/4', as: 'page' });
    await expect(new Response(body).arrayBuffer()).rejects.toThrow('page_too_large');
  });
  it('is only there where the host can tell the public web from its own network', () => {
    expect(worldFromEnvironment({}).pages).toBeUndefined();
    expect(worldFromEnvironment({}, {}, fetch).pages).toBeDefined();
    expect(worldFromEnvironment({ TUPA_PAGES: 'off' }, {}, fetch).pages).toBeUndefined();
    expect(() => worldFromEnvironment({ TUPA_PAGES: 'on' }, {}, fetch)).toThrow('invalid_pages');
  });
});

describe('a server that stands in a private network', () => {
  let visits = 0;
  const server = createServer((request, response) => {
    visits++;
    if (request.url === '/packed') {
      response.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
      return void response.end(gzipSync(html));
    }
    response.writeHead(302, { location: '/packed' }).end();
  });
  beforeAll(() => new Promise<void>((done) => server.listen(0, '127.0.0.1', done)));
  afterAll(() => void server.close());
  const port = () => (server.address() as AddressInfo).port;
  const leadsTo =
    (...addresses: string[]): Parameters<typeof outsideFetch>[0] =>
    (_name, _options, done) =>
      done(
        null,
        addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
      );

  it('looks where a name leads before it connects', async () => {
    for (const found of [['127.0.0.1'], ['1.1.1.1', '192.168.1.1'], ['::1'], []])
      expect(await problem(outsideFetch(leadsTo(...found)), 'http://example.com/')).toBe(
        'page_private',
      );
    // The port of a test cannot be 80, so this asks the inner part alone.
    const inner = outsideFetch(leadsTo('127.0.0.1'));
    await expect(inner(`http://example.com:${port()}/packed`)).rejects.toThrow('page_private');
    await expect(inner(`http://127.0.0.1:${port()}/packed`)).rejects.toThrow('page_private');
    expect(visits).toBe(0);
  });
  it('reads a packed page and leaves a redirect to whoever asked', async () => {
    const { request } = await import('node:http');
    // Stands in for a public server: the name is checked, and the test server answers.
    const near = ((
      url: URL,
      options: Parameters<typeof request>[1] & {
        lookup: (name: string, options: object, done: (error: Error | null) => void) => void;
      },
      done: Parameters<typeof request>[2],
    ) => {
      options.lookup(url.hostname, {}, (error) => expect(error).toBeNull());
      const { lookup: _, ...rest } = options;
      return request(new URL(url.pathname, `http://127.0.0.1:${port()}`), rest, done);
    }) as unknown as typeof request;
    const inner = outsideFetch(leadsTo('1.1.1.1'), { 'http:': near, 'https:': near as never });
    expect((await inner('http://example.com/')).status).toBe(302);
    const { url, body } = await webPages(inner).read({ url: 'http://example.com/', as: 'page' });
    expect(url).toBe('http://example.com/packed');
    expect(await new Response(body).text()).toBe(html);
  });
});
