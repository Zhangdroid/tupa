// Keeps the pages of the web apps in the browser, so they open without a connection. It holds public
// files only: what a person wrote is in the records of each app, and the API never passes through here.
// scripts/build-web.mjs writes the lists below and serves this file as /sw.js. With one other file
// name in a list, the browser takes the worker for a new one and fetches what is missing.

/** The files of each app by its path. The app at the root has an empty path. */
const apps = {};
/** Larger files are kept once something needed them. */
const large = {};
/** Slower than this and the page that is here already wins. */
const patience = 4000;

const cacheOf = (app) => `tupa-pages.${app}`;
const shellOf = (app) => (app ? `/${app}/index.html` : '/index.html');
const appOf = (path) => {
  const [, first] = path.split('/');
  return first && first in apps ? first : '';
};

/** Keeps an app. The page itself comes last, so it never points to files that are not here. */
async function keep(app) {
  const files = apps[app];
  if (!files) return;
  const cache = await caches.open(cacheOf(app));
  const here = new Set((await cache.keys()).map(({ url }) => new URL(url).pathname));
  // Files under assets have their content in their name and never change.
  await cache.addAll(files.filter((file) => !here.has(file) || !file.includes('/assets/')));
  // The first page came before this worker did, so the browser may have some of these already.
  for (const file of large[app].filter((path) => !here.has(path))) {
    const had = await fetch(file, { cache: 'only-if-cached', mode: 'same-origin' }).catch(() => {});
    if (had?.ok) await cache.put(file, had);
  }
  await cache.add(new Request(shellOf(app), { cache: 'no-cache' }));
}
/** The apps that were opened in this browser. */
const kept = async () => {
  const names = await caches.keys();
  return Object.keys(apps).filter((app) => names.includes(cacheOf(app)));
};

addEventListener('install', (event) => {
  event.waitUntil(kept().then((found) => Promise.all(found.map(keep))));
});

// This runs once no page of the older version is open any more.
addEventListener('activate', (event) => {
  const clean = async () => {
    for (const name of await caches.keys()) {
      if (!name.startsWith('tupa-pages.')) continue;
      const app = name.slice('tupa-pages.'.length);
      if (!(app in apps)) {
        await caches.delete(name);
        continue;
      }
      const current = new Set([...apps[app], ...large[app], shellOf(app)]);
      const cache = await caches.open(name);
      for (const request of await cache.keys())
        if (!current.has(new URL(request.url).pathname)) await cache.delete(request);
    }
    await clients.claim();
  };
  event.waitUntil(clean());
});

/** A page says which app it belongs to. */
addEventListener('message', (event) => {
  const { keep: app } = event.data ?? {};
  if (typeof app === 'string') event.waitUntil(keep(app).catch(() => {}));
});

async function page(request, app) {
  const here = () => caches.match(shellOf(app), { cacheName: cacheOf(app) });
  let timer;
  const late = new Promise((done) => {
    timer = setTimeout(() => void here().then((found) => found && done(found)), patience);
  });
  try {
    const answer = await Promise.race([fetch(request), late]);
    // The computer behind the address may be off while the address still answers.
    return (answer.status >= 500 && (await here())) || answer;
  } catch (error) {
    const found = await here();
    if (found) return found;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function asset(request, app) {
  const cache = await caches.open(cacheOf(app));
  const found = await cache.match(request, { ignoreVary: true });
  if (found) return found;
  const answer = await fetch(request);
  const { pathname } = new URL(request.url);
  if (answer.status === 200 && large[app].includes(pathname))
    await cache.put(request, answer.clone()).catch(() => {});
  return answer;
}

/** Small files that keep their name, such as the list of apps. The start page has the icon of each. */
async function plain(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const found = await caches.match(request, { ignoreVary: true });
    if (found) return found;
    throw error;
  }
}

addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== location.origin) return;
  const app = appOf(pathname);
  if (request.mode === 'navigate') {
    // Paths of the server itself, such as a download, stay with it.
    if (!/^\/(v1|mcp|oauth|download|\.well-known|health|openapi\.json)(\/|$)/.test(pathname))
      event.respondWith(page(request, app));
  } else if (pathname.includes('/assets/')) {
    // Also files that this worker does not list: the next one may have kept them already.
    event.respondWith(asset(request, app));
  } else if (apps[app].includes(pathname)) {
    event.respondWith(plain(request));
  }
});
