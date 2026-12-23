// Goes from page to page on the built developer site. The logo, the toolbar and the menu at the side
// have to stay: the same elements, never pale, never moved. Only the content may fade, and it has to
// be whole again at the end.
//
//   pnpm --filter @tupa/dev-site build && node scripts/verify/dev-pages.mjs
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';

const { values } = parseArgs({ options: { root: { type: 'string', default: 'apps/dev/dist' } } });
const root = resolve(values.root);
if (!existsSync(join(root, 'index.html'))) throw Error('The developer site is not built.');
const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};
// Without results, as on a new site.
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const file = join(root, extname(pathname) ? pathname : 'index.html');
  if (!existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  response.end(readFileSync(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  executablePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('pageerror', ({ message }) => problems.push(`error on ${page.url()}: ${message}`));

const dock = (place) => `.t-dock a[href="/${place}"]`;
const side = (path) => `.side a[href="${path}"]`;
/** What is pressed, where it leads, and what has to stay besides the logo and the toolbar. */
const STEPS = [
  [side('/api/records/list-records'), '/api/records/list-records', '.side'],
  [side('/api/records/create-a-record'), '/api/records/create-a-record', '.side'],
  [side('/api/sync'), '/api/sync', '.side'],
  [side('/types'), '/types', '.side'],
  [dock('guides'), '/guides'],
  ['.board a', undefined, '.side'],
  [dock('quality'), '/quality'],
  ['.parts a[href="/runs"]', '/runs', '.parts'],
  ['back', '/quality', '.parts'],
  ['back', undefined],
  [dock('start'), '/start'],
  ['.logo', '/'],
  [dock('api'), '/api'],
];

/** Notes in every frame how clear and where each part is. The result comes from `stop`. */
const watch = (stays) => {
  const clear = (element) => {
    let all = 1;
    for (let at = element; at; at = at.parentElement) all *= getComputedStyle(at).opacity;
    return all;
  };
  const parts = Object.fromEntries(
    ['.logo', '.t-dock', ...stays].map((name) => [name, document.querySelector(name)]),
  );
  const seen = Object.fromEntries(Object.keys(parts).map((name) => [name, []]));
  let on = true;
  let whole = false;
  const look = () => {
    if (!on) return;
    for (const [name, part] of Object.entries(parts)) {
      const { x, y } = part.getBoundingClientRect();
      seen[name].push([clear(part), Math.round(x), Math.round(y)].join());
    }
    whole ||= Boolean(document.activeViewTransition);
    requestAnimationFrame(look);
  };
  look();
  window.stop = () => {
    on = false;
    return {
      whole,
      parts: Object.entries(parts).map(([name, part]) => ({
        name,
        same: part === document.querySelector(name),
        looks: [...new Set(seen[name])],
      })),
      content: [...document.querySelectorAll('[data-view]')].map(clear),
      words: document.querySelector('[data-view]')?.textContent.length ?? 0,
    };
  };
};

/** What the page says. The address changes first, and the page once its code has arrived. */
const wordsOf = () =>
  [...document.querySelectorAll('[data-view]')].map((view) => view.textContent).join();
const isWhole = () => {
  const views = [...document.querySelectorAll('[data-view]')];
  return views.length > 0 && views.every((view) => getComputedStyle(view).opacity === '1');
};
const isOther = (before) => {
  const views = [...document.querySelectorAll('[data-view]')];
  const words = views.map((view) => view.textContent).join();
  return Boolean(words) && words !== before;
};

await page.goto(`${origin}/api/records`);
await page.waitForSelector('.side [aria-current]');
await page.waitForTimeout(800);
for (const [press, to, ...stays] of STEPS) {
  const from = new URL(page.url()).pathname;
  const before = await page.evaluate(wordsOf);
  await page.evaluate(watch, stays);
  if (press === 'back') await page.goBack();
  // Not with the pointer: it would scroll the page first.
  else
    await page
      .locator(press)
      .first()
      .evaluate((link) => link.click());
  await page.waitForFunction((from) => location.pathname !== from, from);
  await page.waitForFunction(isOther, before, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(700);
  // A busy computer may take longer. A page that stays pale is reported below.
  await page.waitForFunction(isWhole, undefined, { timeout: 5000 }).catch(() => {});
  const at = new URL(page.url()).pathname;
  const { whole, parts, content, words } = await page.evaluate(() => window.stop());
  const way = `${from} to ${at}`;
  if (to && at !== to) problems.push(`${way}: expected ${to}`);
  if (whole) problems.push(`${way}: the whole page fades`);
  for (const { name, same, looks } of parts) {
    if (!same) problems.push(`${way}: ${name} was made again`);
    if (looks.length > 1) problems.push(`${way}: ${name} fades or moves (${looks.join(' | ')})`);
  }
  if (!words || content.some((clear) => clear < 1)) problems.push(`${way}: the page stays pale`);
}

// Whoever presses quickly ends on the last page, and sees it.
await page.goto(`${origin}/api/records/create-a-record`);
await page.waitForSelector('.side [aria-current]');
await page.evaluate(
  async (links) => {
    for (const link of links) {
      document.querySelector(link).click();
      await new Promise((done) => setTimeout(done, 40));
    }
  },
  [side('/api/records/list-records'), side('/api/records/create-a-record')],
);
await page.waitForTimeout(700);
await page.waitForFunction(isWhole, undefined, { timeout: 5000 }).catch(() => {});
if (!page.url().endsWith('/create-a-record') || !(await page.evaluate(isWhole)))
  problems.push('Two quick presses leave the page pale or elsewhere.');

await browser.close();
server.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${STEPS.length} changes of page. The logo, the toolbar and the menus stayed.`);
