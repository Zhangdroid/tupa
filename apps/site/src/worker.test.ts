import { expect, it } from 'vite-plus/test';
import { headersFile, NOTHING_LEAVES, WORKER_FIRST } from './headers';
import worker from './worker';

const answers = (name: string) => ({
  fetch: async (request: Request) =>
    new Response(`${name} ${new URL(request.url).pathname}`, {
      status: request.url.endsWith('/lost') ? 404 : 200,
      headers: { 'Content-Type': 'text/markdown' },
    }),
});
const ask = (url: string, more = {}) =>
  worker.fetch(new Request(url), {
    ASSETS: answers('pages'),
    EARLIER: answers('earlier'),
    DEMO: { fetch: async () => new Response('', { status: 404 }) },
    STATUS: { fetch: async () => new Response('', { status: 404 }) },
    ...more,
  });

it('serves the pages and lets the earlier Worker answer the first Trip app', async () => {
  for (const [path, from] of [
    ['/', 'pages'],
    ['/install', 'pages'],
    ['/docs/install', 'pages'],
    ['/i', 'pages'],
    ['/apidocs', 'pages'],
    ['/api/weather/at?day=1', 'earlier'],
    ['/.well-known/apple-app-site-association', 'earlier'],
    ['/.well-known/assetlinks.json', 'pages'],
    ['/icon-512.png', 'earlier'],
  ])
    expect(await (await ask(`https://tupa.one${path}`)).text()).toMatch(new RegExp(`^${from} `));
});

it('sends other addresses on', async () => {
  const www = await ask('https://www.tupa.one/i?v=1');
  expect([www.status, www.headers.get('Location')]).toEqual([301, 'https://tupa.one/i?v=1']);
  const setup = await ask('https://tupa.one/setup');
  expect([setup.status, setup.headers.get('Location')]).toEqual([302, 'https://tupa.one/setup.md']);
});

it('lets a page send only to itself and to the counts, and shows the guide as text', async () => {
  const policy = async (path: string) =>
    (await ask(`https://tupa.one${path}`)).headers.get('Content-Security-Policy');
  for (const path of ['/', '/install', '/lost']) {
    const rules = (await policy(path))!.split('; ');
    expect(rules).toContain("connect-src 'self' https://counts.tupa.one");
    // Only the script that Cloudflare adds, not all that lies at its address.
    expect(rules).toContain(
      "script-src 'self' https://static.cloudflareinsights.com/beacon.min.js/",
    );
  }
  // Both rules hold on the page for import links, so the stricter one counts.
  expect(NOTHING_LEAVES).toContain("script-src 'self'; connect-src 'none'");
  const guide = await ask('https://tupa.one/setup.md');
  expect(guide.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
  const file = await ask('https://tupa.one/assets/lost');
  expect([file.status, file.headers.get('Cache-Control')]).toEqual([404, null]);
});

it('leaves everything to the files that needs no answer of its own', () => {
  const isAsked = (path: string) =>
    WORKER_FIRST.some((one) =>
      one.endsWith('/*') ? path.startsWith(one.slice(0, -1)) : path === one,
    );
  for (const path of ['/', '/install', '/docs/install', '/i', '/setup.md', '/assets/main.js'])
    expect(isAsked(path), path).toBe(false);
  for (const path of ['/setup', '/apps', '/api/photos', '/.well-known/x', '/icon-512.png'])
    expect(isAsked(path), path).toBe(true);
  // Cloudflare ignores a longer line.
  expect(
    Math.max(
      ...headersFile()
        .split('\n')
        .map((line) => line.length),
    ),
  ).toBeLessThan(2000);
});

it('writes into the list of apps where each one can be used', async () => {
  const page = { fetch: async () => new Response('<head></head>', { headers: { ETag: '"1"' } }) };
  const status = (answer: () => Response) => ({
    ASSETS: page,
    DEMO: { fetch: async () => new Response('', { status: 404 }) },
    STATUS: { fetch: async () => answer() },
  });
  const none = await ask('https://tupa.one/apps', { ASSETS: page });
  expect(await none.text()).toBe('<head></head>');

  const data = { apps: { trip: '</script><b>' } };
  const known = await ask(
    'https://tupa.one/apps',
    status(() => Response.json(data)),
  );
  expect([known.headers.get('ETag'), known.headers.get('Cache-Control')]).toEqual([
    null,
    'no-cache',
  ]);
  expect(known.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
  const html = await known.text();
  const [, written = ''] = /<script type="application\/json" id="status">(.*?)<\/script>/.exec(
    html,
  )!;
  expect(JSON.parse(written)).toEqual(data);

  const broken = await ask(
    'https://tupa.one/apps',
    status(() => new Response('oops')),
  );
  expect(await broken.text()).toBe(html);
});

it('uses the inventory of the deployed demo even when the phone status is down and drops it on failure', async () => {
  const ASSETS = { fetch: async () => new Response('<head></head>') };
  const inventory = { version: 'abc', apps: ['home', 'trip'] };
  const answer = await ask('https://tupa.one/apps', {
    ASSETS,
    DEMO: {
      fetch: async (request: Request) => {
        expect(request.url).toBe('https://demo.tupa.one/web-apps.json');
        return Response.json(inventory);
      },
    },
  });
  expect(await answer.text()).toContain(`id="demo">${JSON.stringify(inventory)}</script>`);
  const missing = await ask('https://tupa.one/apps', { ASSETS });
  expect(await missing.text()).not.toContain('id="demo"');
});

it('uses the deployed Home catalog only when the demo predates web-apps.json', async () => {
  const load = async (code: number, catalog: unknown) => {
    const requests: string[] = [];
    const page = await ask('https://tupa.one/apps', {
      ASSETS: { fetch: async () => new Response('<head></head>') },
      DEMO: {
        fetch: async (request: Request) => {
          const path = new URL(request.url).pathname;
          requests.push(path);
          if (path === '/apps.json') return Response.json(catalog);
          if (path === '/')
            return new Response('<meta name="tupa-version" content="2026-12-31 d0a2f740"/>');
          return new Response('', { status: code });
        },
      },
    });
    const data = /id="demo">(.*?)<\/script>/.exec(await page.text())?.[1];
    return { requests, data: data && JSON.parse(data) };
  };
  const catalog = [{ path: 'trip', name: 'Trip' }];
  expect((await load(404, catalog)).data).toEqual({
    version: '2026-12-31 d0a2f740',
    apps: ['home', 'trip'],
  });
  expect((await load(404, [{ path: '../other' }])).data).toBeUndefined();
  expect(await load(503, catalog)).toEqual({ requests: ['/web-apps.json'], data: undefined });
});
