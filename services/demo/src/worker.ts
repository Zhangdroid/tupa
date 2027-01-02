/// <reference lib="webworker" />
import type { Database } from '@sqlite.org/sqlite-wasm';
import {
  demoAddress,
  type DemoAnswer,
  type DemoOpening,
  type DemoRequest,
  type DemoState,
  type DemoVisit,
} from '@tupa/account/demo';
import { serverPaths, serveTabs } from '@tupa/account/demo/stand-in';
import { follow } from './clock';
import { type Engine, startEngine, warmEngine } from './engine';
import { featuresOf, featuresOfDemo } from './features';
import { visit } from './people';
import { libraryName, moveIn, preparedAddress, unpack } from './prepared';
import { bootstrap, fixed, type Library, situations } from './situations';
import { kept, keptObjects } from './store';
import { nameSources } from './world';

/*
 * The server of the public demo. It runs in this browser as a service worker, so every tab and every
 * app asks it as they would ask a real one, and nothing they send leaves the browser. Where a browser
 * has no service workers, the page starts this same file as an ordinary worker.
 */

declare const self: ServiceWorkerGlobalScope;

const { origin } = self.location;
const build = String(import.meta.env.VITE_TUPA_DEMO ?? '');
const isService = 'registration' in self;

/** What is known about one library besides its database. */
interface About {
  /** The day, language, apps and build that its examples are for. */
  made: string;
  /** The last change that belongs to the examples. */
  last: number;
  /** The ID of Alex in this library. */
  person?: string;
  /** The files behind its examples, by their hash. */
  files?: Record<string, string>;
  /** Stands in for the cookie, which a service worker can't set. */
  deviceKey?: string;
  /** The one from before this browser became the new phone, for a visitor who turns back. */
  before?: string;
}
interface Running {
  library: Library;
  engine: Engine;
  about: About;
}

let state: DemoState & { opening: Omit<DemoOpening, 'now'> & { ahead: number } } = {
  situation: 'everyday',
  connected: true,
  opening: { locale: 'en', app: '/', label: 'Browser', settings: {}, isNewPhone: false, ahead: 0 },
};
let known: Promise<void> | undefined;
/** The browser stops this worker when nobody asks, so the first question reads what was kept. */
const remember = () =>
  (known ??= kept.read<typeof state>('state').then((saved) => {
    if (saved) state = saved;
    follow(state.opening.ahead);
  }));

const jsonOf = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** The database is loaded while the page asks its first question. */
warmEngine();

/** The examples as the build wrote them. */
async function preparedLibrary(name: string) {
  const file = await fetch(preparedAddress(build, name));
  if (!file.ok || !file.body) throw Error(`The examples ${name} answer ${file.status}.`);
  return unpack(file.body);
}

async function start(library: Library): Promise<Running> {
  const { locale, app, label, settings } = state.opening;
  nameSources(locale);
  const saved = await kept.read<{ data?: Uint8Array; about: About }>(library);
  const made = [new Date().toDateString(), locale, build, app === '/sample/' && app].join(' ');
  const { platform } = situations[state.situation];
  let files = saved?.about.files ?? {};
  const server = (data?: Uint8Array, adapt?: (db: Database) => void) =>
    startEngine({
      origin,
      data,
      adapt,
      objects: keptObjects(library, () => files),
      platform: fixed(origin, platform),
    });
  if (saved?.data) {
    const engine = await server(saved.data);
    if (saved.about.made === made || (await lastChange(engine)) > saved.about.last)
      return { library, engine, about: saved.about };
    engine.close();
  }
  // New examples: a new day, another language or a new version, and nothing that would be lost.
  await kept.removeAll(`${library}/`);
  const about: About = { made, last: 0 };
  let engine: Engine;
  if (library === 'setup') engine = await server();
  else {
    const { about: prepared, data } = await preparedLibrary(
      libraryName(locale, { isEmpty: library === 'empty', app }),
    );
    // Each library has a person of its own, so that no app mistakes the last copy for this one.
    const person = crypto.randomUUID();
    engine = await server(data, (db) =>
      moveIn(db, prepared, { now: Date.now(), person, origin, label }),
    );
    files = prepared.files;
    Object.assign(about, { person, files, deviceKey: prepared.deviceKey });
    if (Object.keys(settings).length) {
      const { deviceKey } = prepared;
      const session = await ask<{ accessToken: string }>(engine, '/v1/auth/device/session', {
        deviceKey,
      });
      await engine.request('/v1/me/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify({ settings }),
      });
    }
  }
  about.last = await lastChange(engine);
  const running = { library, engine, about };
  await save(running);
  return running;
}

async function ask<Result>(engine: Engine, path: string, body: unknown) {
  const response = await engine.request(path, jsonOf(body));
  if (!response.ok) throw Error(`${path}: ${response.status} ${await response.text()}`);
  return (await response.json()) as Result;
}
const lastChange = async ({ platform }: Engine) => {
  const [row] = await platform.db.all<{ last: number | null }>(
    'SELECT max(seq) AS last FROM changes',
  );
  return row?.last ?? 0;
};
const save = ({ library, engine, about }: Running) =>
  kept.write(library, { data: engine.save(), about });

let running: Promise<Running> | undefined;
/** Keeps the library as it is and closes it. The next question opens the one that fits by then. */
const leave = async () => {
  if (running) await save(await running);
  running = undefined;
};
const current = () => {
  const { library } = situations[state.situation];
  return (running ??= start(library).then(async (now) => {
    await arrange(now);
    return now;
  }));
};

/** Makes the server the one of the chosen situation, with the same records. */
async function arrange({ engine }: Running) {
  const { more, platform } = situations[state.situation];
  engine.change({
    ...fixed(origin, platform),
    ...(state.situation === 'failing' && {
      storage: { ...engine.platform.storage, get: () => Promise.reject(Error('unreachable')) },
    }),
  });
  const { db } = engine.platform;
  await db.run("DELETE FROM blobs WHERE hash='counted-only'");
  if (more)
    await db.run(
      `INSERT INTO blobs(zone,hash,size,created) SELECT z.id,'counted-only',?,? FROM zones z
       JOIN spaces s ON s.id=z.space JOIN users u ON u.id=s.owner AND u.admin=1
       WHERE z.name='Personal'`,
      more,
      Date.now(),
    );
}

let saving: Promise<void> | undefined;
let waiting = false;
/** Several changes in a row are kept once. */
const keep = () => {
  waiting = true;
  return (saving ??= (async () => {
    while (waiting) {
      await new Promise((done) => setTimeout(done, 300));
      waiting = false;
      if (running) await save(await running);
    }
    saving = undefined;
  })());
};

/** The page behind the link that a new server prints. */
async function setupPage() {
  const { engine } = await current();
  const { ticket } = await ask<{ ticket: string }>(engine, '/v1/auth/setup', { bootstrap });
  return `/setup#${ticket}`;
}

const visits: Record<DemoVisit, true> = { assistant: true, invitation: true, phone: true };

async function control(request: DemoRequest): Promise<DemoAnswer> {
  let next: string | undefined;
  const { situation, opening } = state;
  if (request.do === 'open') {
    const {
      do: _,
      now,
      ...asked
    } = { ...request, ahead: opening.ahead + request.now - Date.now() };
    if (Math.abs(asked.ahead - opening.ahead) > 60_000) await leave();
    follow(asked.ahead);
    state = { ...state, opening: asked };
    // Another language brings its own examples, unless something was changed here.
    if (asked.locale !== opening.locale || asked.app === '/sample/') await leave();
    const { about } = await current();
    if (about.before && !asked.isNewPhone) {
      about.deviceKey ??= about.before;
      delete about.before;
    }
  } else if (request.do === 'change') {
    state = {
      ...state,
      situation: request.situation ?? situation,
      connected: request.connected ?? state.connected,
    };
    const [before, after] = [situations[situation].library, situations[state.situation].library];
    if (before !== after) {
      await leave();
      // The links of a new server work once, so that one starts again each time.
      if (after === 'setup') await kept.remove('setup');
      next = after === 'setup' ? await setupPage() : '/';
    } else if (running) await arrange(await running);
  } else if (request.do === 'again') {
    const { library, about } = await current();
    await kept.write(library, { about });
    running = undefined;
    state = { ...state, situation: 'everyday', connected: true };
    next = '/';
  } else if (Object.hasOwn(visits, request.what)) {
    const { engine, about } = await current();
    next = await visit(request.what, { engine, origin, locale: opening.locale });
    // The new phone is this browser, so it can't be signed in already.
    if (request.what === 'phone' && about.deviceKey) {
      about.before = about.deviceKey;
      delete about.deviceKey;
    }
  }
  await kept.write('state', state);
  await current();
  const others = await Promise.all(
    (['full', 'empty'] as const).map((library) => kept.read<{ about: About }>(library)),
  );
  return {
    situation: state.situation,
    connected: state.connected,
    people: others.flatMap((one) => one?.about.person ?? []),
    ...(next && { next }),
  };
}

/** Sign-ins stay in a cookie on a real server. Here this worker keeps them. */
async function answer(request: Request) {
  const now = await current();
  const { engine, about } = now;
  const { pathname, search } = new URL(request.url);
  let body: BodyInit | undefined = ['GET', 'HEAD'].includes(request.method)
    ? undefined
    : await request.arrayBuffer();
  const inJar = /^\/v1\/auth\/device(\/claim)?$/.test(pathname);
  if (inJar || pathname === '/v1/auth/device/session') {
    const asked = JSON.parse(new TextDecoder().decode(body as ArrayBuffer) || '{}') as object;
    body = JSON.stringify(
      inJar ? { ...asked, cookie: false } : { deviceKey: about.deviceKey, ...asked },
    );
  }
  let response = await engine.request(pathname + search, {
    method: request.method,
    headers: request.headers,
    ...(body !== undefined && { body }),
  });
  // What only fills the server is no file that someone could download.
  if (response.ok && request.method === 'GET' && pathname.endsWith('/assets')) {
    const page = (await response.json()) as { items: { hash: string }[] };
    const items = page.items.filter(({ hash }) => hash !== 'counted-only');
    return Response.json({ ...page, items });
  }
  if (inJar && response.ok) {
    const { deviceKey, ...rest } = (await response.json()) as { deviceKey: string };
    about.deviceKey = deviceKey;
    delete about.before;
    response = Response.json(rest, { status: response.status });
  } else if (pathname === '/v1/auth/logout' || (!inJar && response.status === 401)) {
    if (/^\/v1\/auth\/(logout|device\/session)$/.test(pathname)) delete about.deviceKey;
  }
  return response;
}

/** One after the other, so that nobody asks a library that is being replaced. */
let turn: Promise<unknown> = Promise.resolve();

/** Tells the page what was used, which counts it, see services/counts. A request may come from a worker of the page. */
const tell = async (id: string, used: string[]) => {
  if (!used.length) return;
  if (!isService) return (self as unknown as DedicatedWorkerGlobalScope).postMessage({ used });
  const pages = await self.clients.matchAll({ type: 'window' });
  const page = pages.find((one) => one.id === id) ?? pages.find((one) => one.focused) ?? pages[0];
  page?.postMessage({ used });
};

/** `from` is the page that asks. What is given to `later` may go on after the answer. */
async function handle(request: Request, from: string, later: (work: Promise<unknown>) => void) {
  await remember();
  const { method } = request;
  const { pathname } = new URL(request.url);
  if (pathname === demoAddress) {
    const asked = (await request.json()) as DemoRequest;
    later(tell(from, featuresOfDemo(asked)));
    const result = turn.then(() => control(asked));
    turn = result.catch(() => {});
    try {
      return Response.json(await result);
    } catch (error) {
      console.error(error);
      return Response.json({ error: String(error) }, { status: 500 });
    }
  }
  await turn;
  if (!state.connected) return Response.error();
  const isSync = method === 'POST' && pathname === '/v1/sync';
  const body = isSync ? await request.clone().text() : undefined;
  const response = await answer(request);
  if (method === 'GET') return response;
  if (response.ok) later(tell(from, featuresOf(method, pathname, body)));
  // An ordinary worker ends with its page, so what it says was kept has to be kept by then.
  if (isService) later(keep());
  else await save(await current());
  if (!/event-stream/.test(response.headers.get('Content-Type') ?? '')) return response;
  // An answer of the assistant is written down when it ends.
  const reader = response.body!.getReader();
  const words = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (value) controller.enqueue(value);
      if (!done) return;
      controller.close();
      void keep();
    },
    cancel: () => reader.cancel(),
  });
  return new Response(words, response);
}

/** The icon of an app stands on each of its pages, also after the connection is gone. */
async function icon(request: Request) {
  const cache = await caches.open('tupa-demo-icons');
  try {
    const answer = await fetch(request);
    if (answer.ok) await cache.put(request, answer.clone()).catch(() => {});
    return answer;
  } catch (error) {
    const found = await cache.match(request, { ignoreVary: true });
    if (found) return found;
    throw error;
  }
}

if (isService) {
  self.addEventListener('install', () => void self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
  // A page that was loaded past this worker asks to be taken in.
  self.addEventListener('message', (event) => event.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (url.origin === origin && serverPaths.test(url.pathname))
      event.respondWith(handle(event.request, event.clientId, (work) => event.waitUntil(work)));
    else if (url.origin === origin && url.pathname.endsWith('/icon.svg'))
      event.respondWith(icon(event.request));
  });
} else serveTabs((request) => handle(request, '', () => {}));
