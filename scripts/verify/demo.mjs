// Opens every page of every app in the public demo and says which ones the demo can't show.
//
//   pnpm check:demo            all apps, after `node scripts/build-web.mjs --demo`
//   pnpm check:demo trip       one of them
//   pnpm check:demo --in-app   in a browser without service workers, as inside the app of X on an iPhone
//
// The list of pages comes from the routes of the apps, so a new page that no example leads to fails
// here. docs/operate/demo.md says how to give it one.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { harmless, withoutDrawing } from './abilities.mjs';
import { findBrowser } from './browser.mjs';
import { serveApps } from './serve.mjs';

const isInApp = process.argv.includes('--in-app');
const only = process.argv.slice(2).filter((word) => word !== '--in-app');
const template = 'scripts/new-app/template';
const apps = readdirSync('apps')
  .map((folder) => ({ folder: join('apps', folder) }))
  .filter(({ folder }) => existsSync(join(folder, 'package.json')))
  .flatMap(({ folder }) => {
    const { tupa } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    return tupa === false ? [] : [{ folder, path: tupa?.path ?? '' }];
  });
if (existsSync(join(template, 'dist/client'))) apps.push({ folder: template, path: 'sample' });

/** Every page an app has, such as `/trip/$tripId`, from the file that the build of its routes writes. */
const pagesOf = ({ folder, path }) => {
  const [, list] =
    /fullPaths:([^;]+?)fileRoutesByTo/.exec(
      readFileSync(join(folder, 'src/routeTree.gen.ts'), 'utf8'),
    ) ?? [];
  const pages = [...(list ?? '').matchAll(/'([^']+)'/g)].map(([, page]) => page);
  if (!pages.length) throw Error(`${folder} has no list of its pages.`);
  return pages.map((page) => (path ? `/${path}${page}` : page));
};
const plain = (path) => path.replace(/(.)\/$/, '$1');
const matches = (page, path) =>
  new RegExp(`^${plain(page).replace(/\/\$[^/]+/g, '/[^/]+')}$`).test(plain(path));

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
const site = await serveApps('dist/demo', new Map([['sample', resolve(template, 'dist/client')]]));
const browser = await chromium.launch({ executablePath });
const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
// Everything a visitor reads has to come from the demo itself. Only photos may lie elsewhere.
const outside = new Set();
await context.route(
  (url) => url.origin !== site.origin && url.protocol.startsWith('http'),
  (route) => {
    if (route.request().resourceType() !== 'image')
      outside.add(new URL(route.request().url()).host);
    return route.abort();
  },
);
await context.addInitScript(withoutDrawing);
if (isInApp) await context.addInitScript(() => delete Navigator.prototype.serviceWorker);

const problems = new Set();
// A link to the demo needs its card where people post it.
for (const { path } of apps.filter(({ path }) => path !== 'sample')) {
  // A change of one app builds only that one.
  if (only.length && !only.includes(path || 'home')) continue;
  const html = readFileSync(join('dist/demo', path, 'index.html'), 'utf8');
  const [, picture] = /<meta property="og:image" content="([^"]+)"/.exec(html) ?? [];
  if (!picture || !existsSync(join('dist/demo', new URL(picture).pathname)))
    problems.add(`/${path} has no picture for a link to it.`);
}
const reached = new Set();
/** What the server says on purpose in the situation that is shown. */
let expected = () => false;
const page = await context.newPage();
const here = () => new URL(page.url()).pathname;
page.on('pageerror', ({ message }) => {
  if (!harmless(message)) problems.add(`${here()} failed: ${message}`);
});
page.on('response', (response) => {
  const { pathname, origin } = new URL(response.url());
  // The first question of an app may come before its sign-in. It asks again right after.
  const early = response.status() === 401 && !pathname.startsWith('/v1/auth/');
  if (origin === site.origin && response.status() >= 400 && !early && !expected(response.status()))
    problems.add(`${here()} asked for ${pathname} and got ${response.status()}.`);
});

/** Opens an address and gives the words on it, once it has stopped to fill. */
async function open(address) {
  // An address with only another part after the # would not load again.
  await page.goto('about:blank');
  await page.goto(site.origin + address);
  await page.locator('h1').first().waitFor({ timeout: 40_000 });
  let last;
  for (let same = 0, turn = 0; same < 4 && turn < 40; turn++) {
    await page.waitForTimeout(150);
    const now = await page.locator('body').innerText();
    same = now === last ? same + 1 : 0;
    last = now;
  }
  const { pathname } = new URL(address, site.origin);
  // An address such as /trip/settings opens a sheet over the first page.
  const isSheet = (await page.locator('dialog[open]').count()) > 0;
  if (plain(here()) !== plain(pathname) && !isSheet)
    problems.add(`${pathname} leads to ${here()} instead.`);
  else reached.add(pathname);
  return last;
}
/** What the button of the demo asks for. */
const ask = (request) =>
  page.evaluate(
    async (request) =>
      (await fetch('/v1/demo', { method: 'POST', body: JSON.stringify(request) })).json(),
    request,
  );
const { demoSituations, demoVisits } = await import('../../packages/account/src/demo/lists.ts');

const chosen = apps.filter(({ path }) => !only.length || only.includes(path || 'home'));
const full = new Map();
for (const { path } of chosen) {
  const start = path ? `/${path}/` : '/';
  await open(start);
  if (!(await page.locator('.ta-demo').isVisible()))
    problems.add(`${start} does not say that it is a demo.`);
}
for (const { path } of chosen) {
  const app = { path, start: path ? `/${path}/` : '/' };
  // On the first visit the examples can come after everything else has been still for a while.
  full.set(app.start, await open(app.start));
  const links = await page.$$eval('a[href]', (all) => all.map(({ href }) => href));
  const pages = pagesOf(apps.find((one) => one.path === path));
  const waiting = [
    // Without a variable part the address is known. The others need an example that leads there.
    ...pages.filter((one) => !one.includes('$') && !/\/(join|pair|setup|connect)$/.test(one)),
    ...pages
      .filter((one) => one.includes('$'))
      .flatMap((one) => {
        const link = links.find((href) => matches(one, new URL(href).pathname));
        return link ? [new URL(link).pathname] : [];
      }),
  ];
  for (const address of waiting) if (!reached.has(address)) await open(address);
}
// What somebody else begins: an invitation, a new phone and an assistant that asks.
if (!only.length || only.includes('home')) {
  for (const what of demoVisits) {
    await open('/');
    // A new phone is not signed in yet.
    expected = (status) => what === 'phone' && status === 401;
    const { next } = await ask({ do: 'visit', what });
    // It brings a secret after the #, which the page takes out of the address.
    await open(next);
    expected = () => false;
  }
  for (const situation of demoSituations) {
    if (situation === 'everyday') continue;
    expected = (status) =>
      (situation === 'setup' && status === 401) || (situation === 'failing' && status >= 500);
    await open('/');
    const { next } = await ask({ do: 'change', situation });
    await open(next ?? '/');
    if (situation === 'setup') continue;
    for (const { path } of chosen) {
      if (!path) {
        await open('/data');
        continue;
      }
      const words = await open(`/${path}/`);
      if (situation !== 'empty' || words !== full.get(`/${path}/`)) continue;
      // On a busy computer the examples may have come after that first look, so look once more.
      await ask({ do: 'change', situation: 'everyday' });
      const again = await open(`/${path}/`);
      await ask({ do: 'change', situation });
      if (words === again)
        problems.add(
          `/${path}/ looks the same with and without examples. Give the app addSamples.`,
        );
    }
  }
}
for (const app of chosen)
  for (const one of pagesOf(app))
    if (![...reached].some((path) => matches(one, path)))
      problems.add(`Nothing in the demo leads to ${one}.`);
for (const host of outside) problems.add(`The demo asks ${host}, so it is not all made up.`);

// Right after a release the files of a page can be missing for a moment. It comes back by itself.
for (const kind of ['stylesheet', 'script']) {
  const bare = await context.newPage();
  let loads = 0;
  bare.on('request', (request) => (loads += request.isNavigationRequest() ? 1 : 0));
  await bare.route('**/assets/**', (route) =>
    route.request().resourceType() === kind && loads < 3
      ? route.fulfill({ status: 404, contentType: 'text/html', body: '' })
      : route.fallback(),
  );
  await bare.goto(site.origin);
  await bare.waitForTimeout(6000);
  if (loads !== 3 || !(await bare.locator('h1').count()))
    problems.add(`Without a ${kind} the page loads ${loads} times, not 3.`);
  await bare.close();
}

await browser.close();
site.close();
for (const problem of problems) console.log(`✗ ${problem}`);
console.log(`${reached.size} pages opened in the demo, ${problems.size} problems.`);
process.exitCode = problems.size ? 1 : 0;
