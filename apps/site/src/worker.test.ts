import { expect, it } from 'vite-plus/test';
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
    STATUS: { fetch: async () => new Response('', { status: 404 }) },
    ...more,
  });

it('serves the pages and lets the earlier Worker answer the first Trip app', async () => {
  for (const [path, from] of [
    ['/', 'pages'],
    ['/docs/install', 'pages'],
    ['/i', 'pages'],
    ['/apidocs', 'pages'],
    ['/api/weather/at?day=1', 'earlier'],
    ['/.well-known/apple-app-site-association', 'earlier'],
    ['/icon-512.png', 'earlier'],
  ])
    expect(await (await ask(`https://tupa.one${path}`)).text()).toMatch(new RegExp(`^${from} `));
});

it('sends other addresses on', async () => {
  const www = await ask('https://www.tupa.one/i?v=1');
  expect([www.status, www.headers.get('Location')]).toEqual([301, 'https://tupa.one/i?v=1']);
  const setup = await ask('https://tupa.one/setup');
  expect([setup.status, setup.headers.get('Location')]).toEqual([302, 'https://tupa.one/setup.md']);
  const install = await ask('https://tupa.one/install');
  expect([install.status, install.headers.get('Location')]).toEqual([
    302,
    'https://tupa.one/docs/install',
  ]);
});

it('lets only the home page fetch, and shows the guide as text', async () => {
  const policy = async (path: string) =>
    (await ask(`https://tupa.one${path}`)).headers.get('Content-Security-Policy');
  expect(await policy('/')).toContain("connect-src 'self'");
  expect(await policy('/i')).toContain("connect-src 'none'");
  expect(await policy('/lost')).toContain("connect-src 'none'");
  const guide = await ask('https://tupa.one/setup.md');
  expect(guide.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
  const file = await ask('https://tupa.one/assets/lost');
  expect([file.status, file.headers.get('Cache-Control')]).toEqual([404, null]);
});

it('writes into the list of apps where each one can be used', async () => {
  const page = { fetch: async () => new Response('<head></head>', { headers: { ETag: '"1"' } }) };
  const status = (answer: () => Response) => ({
    ASSETS: page,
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
