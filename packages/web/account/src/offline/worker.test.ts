import { expect, it } from 'vite-plus/test';
import written from './worker.js?raw';

const origin = 'https://my.example.test';
type Kept = Map<string, Map<string, string>>;

/** The worker of one build, on a browser that has kept `kept` and a server that has `files`. */
function worker(
  lists: { apps: Record<string, string[]>; large?: Record<string, string[]> },
  files: Record<string, string>,
  kept: Kept = new Map(),
) {
  const server = { files, down: false, status: 200 };
  const pathOf = (request: Request | string) =>
    new URL(typeof request === 'string' ? request : request.url, origin).pathname;
  const get = async (request: Request | string, options?: { cache?: string }) => {
    if (server.down) throw new TypeError('Failed to fetch');
    if (options?.cache === 'only-if-cached') throw new TypeError('Failed to fetch');
    const text = server.files[pathOf(request)];
    if (server.status !== 200) return new Response('', { status: server.status });
    return new Response(text ?? '', { status: text === undefined ? 404 : 200 });
  };
  const open = async (name: string) => {
    const cache = kept.get(name) ?? new Map<string, string>();
    kept.set(name, cache);
    const add = async (request: Request | string) => {
      const answer = await get(request);
      if (!answer.ok) throw new TypeError('Request failed');
      cache.set(pathOf(request), await answer.text());
    };
    return {
      keys: async () => [...cache.keys()].map((path) => ({ url: origin + path })),
      add,
      addAll: (all: string[]) => Promise.all(all.map(add)),
      put: async (request: Request | string, answer: Response) =>
        void cache.set(pathOf(request), await answer.text()),
      delete: async ({ url }: { url: string }) => cache.delete(pathOf(url)),
      match: async (request: Request | string) => {
        const text = cache.get(pathOf(request));
        return text === undefined ? undefined : new Response(text);
      },
    };
  };
  const listeners: Record<string, (event: object) => void> = {};
  let source = written;
  const large = lists.large ?? Object.fromEntries(Object.keys(lists.apps).map((app) => [app, []]));
  for (const [name, list] of Object.entries({ apps: lists.apps, large }))
    source = source.replace(`const ${name} = {};`, `const ${name} = ${JSON.stringify(list)};`);
  const browser: Record<string, unknown> = {
    ...{ URL, Response, setTimeout, clearTimeout, fetch: get, location: { origin } },
    Request: class {
      url: string;
      constructor(path: string) {
        this.url = origin + path;
      }
    },
    clients: { claim: async () => {} },
    caches: {
      open,
      keys: async () => [...kept.keys()],
      delete: async (name: string) => kept.delete(name),
      match: async (request: Request | string, { cacheName }: { cacheName?: string }) => {
        for (const name of cacheName ? [cacheName] : [...kept.keys()]) {
          const found = kept.has(name) && (await (await open(name)).match(request));
          if (found) return found;
        }
        return undefined;
      },
    },
    addEventListener: (type: string, listener: (event: object) => void) =>
      (listeners[type] = listener),
  };
  // The names of a browser, given to the file as it is written.
  // eslint-disable-next-line no-new-func, typescript/no-implied-eval
  new Function(...Object.keys(browser), source)(...Object.values(browser));
  const wait = async (type: string, event = {}) => {
    let work: Promise<unknown> | undefined;
    listeners[type]!({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) });
    await work;
  };
  return {
    server,
    kept,
    install: () => wait('install'),
    activate: () => wait('activate'),
    keep: (app: string) => wait('message', { data: { keep: app } }),
    /** What the worker answers, or undefined when it leaves the request to the browser. */
    async get(path: string, mode = 'navigate') {
      let answer: Promise<Response> | undefined;
      listeners.fetch!({
        request: { url: new URL(path, origin).href, method: 'GET', mode },
        respondWith: (given: Promise<Response>) => (answer = given),
      });
      return answer && (await answer).text();
    },
  };
}
const lists = { apps: { '': ['/assets/home-1.js'], trip: ['/trip/assets/trip-1.js'] } };
const files = {
  '/index.html': 'home 1',
  '/assets/home-1.js': 'home code',
  '/trip/index.html': 'trip 1',
  '/trip/': 'trip 1',
  '/trip/assets/trip-1.js': 'trip code',
};

it('opens an app that was used before without a connection, and only that one', async () => {
  const browser = worker(lists, files);
  await browser.keep('trip');
  browser.server.down = true;
  expect(await browser.get('/trip/plans/1')).toBe('trip 1');
  expect(await browser.get('/trip')).toBe('trip 1');
  expect(await browser.get('/trip/assets/trip-1.js', 'cors')).toBe('trip code');
  await expect(browser.get('/settings')).rejects.toThrow('Failed to fetch');
});

it('has the icon of an app on the start page before that app was opened', async () => {
  const icon = '/trip/icon.svg';
  const browser = worker(
    { apps: { '': [icon], trip: [icon, '/trip/assets/trip-1.js'] } },
    { ...files, [icon]: 'icon' },
  );
  await browser.keep('');
  browser.server.down = true;
  expect(await browser.get(icon, 'no-cors')).toBe('icon');
});

it('prefers the page of the server, except when the server is broken', async () => {
  const browser = worker(lists, { ...files });
  await browser.keep('trip');
  browser.server.files['/trip/'] = 'trip 2';
  expect(await browser.get('/trip/')).toBe('trip 2');
  browser.server.status = 502;
  expect(await browser.get('/trip/')).toBe('trip 1');
});

it('never touches the API or another site', async () => {
  const browser = worker(lists, files);
  await browser.keep('');
  for (const path of ['/v1/me', '/download/abc', '/oauth/authorize', 'https://example.org/'])
    expect(await browser.get(path), path).toBeUndefined();
  expect(await browser.get('/v1/records', 'cors')).toBeUndefined();
});

it('keeps the old version whole until the new one has everything', async () => {
  const browser = worker(lists, files);
  await browser.keep('trip');
  const next = {
    '/trip/index.html': 'trip 2',
    '/trip/': 'trip 2',
    '/trip/assets/trip-2.js': 'new code',
  };
  const newer = { apps: { '': [], trip: ['/trip/assets/trip-2.js', '/trip/icon.svg'] } };
  // The icon is missing, so this version cannot be kept.
  const broken = worker(newer, next, browser.kept);
  await expect(broken.install()).rejects.toThrow('Request failed');
  broken.server.down = true;
  expect(await broken.get('/trip/')).toBe('trip 1');

  const whole = worker(newer, { ...next, '/trip/icon.svg': 'icon' }, browser.kept);
  await whole.install();
  // A page of the old version may still be open and load more of itself.
  expect(browser.kept.get('tupa-pages.trip')?.has('/trip/assets/trip-1.js')).toBe(true);
  // The old worker still answers, also for a page that is already new.
  browser.server.down = true;
  expect(await browser.get('/trip/')).toBe('trip 2');
  expect(await browser.get('/trip/assets/trip-2.js', 'cors')).toBe('new code');
  await whole.activate();
  expect([...browser.kept.get('tupa-pages.trip')!.keys()].toSorted()).toEqual([
    '/trip/assets/trip-2.js',
    '/trip/icon.svg',
    '/trip/index.html',
  ]);
});
