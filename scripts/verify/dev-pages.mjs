// Goes from page to page on the built developer site. The logo, the toolbar and the menu at the side
// have to stay: the same elements, never pale, never moved. Only the content may fade, and it has to
// be whole again at the end. Then everything that folds or switches inside a page: it has to go both ways,
// and its height has to move, not jump.
//
//   pnpm --filter @tupa/dev-site build && node scripts/verify/dev-pages.mjs
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';

const { values } = parseArgs({
  options: { root: { type: 'string', default: 'services/dev/dist' } },
});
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
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
// The elements are the same without the drawn surfaces, which take long without a graphics card.
await page.addInitScript(() => {
  // oxlint-disable-next-line typescript/unbound-method
  const context = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    return kind.startsWith('webgl') ? null : context.call(this, kind, ...args);
  };
});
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
  [side('/tools'), '/tools', '.side'],
  [side('/tools/get_context'), '/tools/get_context', '.side'],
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
/** Whether the last change has ended: nothing is pale and nothing glides any more. */
const isWhole = () => {
  const parts = [...document.querySelectorAll('[data-area], [data-view]')];
  return (
    parts.length > 0 &&
    parts.every((part) => {
      const { opacity, translate } = getComputedStyle(part);
      return opacity === '1' && translate === 'none' && !('fades' in part.dataset);
    })
  );
};
/** A busy computer draws a frame now and then, so this takes as long as it takes there. */
const settle = async () => {
  await page.waitForTimeout(300);
  await page.waitForFunction(isWhole, undefined, { timeout: 60_000, polling: 100 }).catch(() => {});
};
const isOther = (before) => {
  const views = [...document.querySelectorAll('[data-view]')];
  const words = views.map((view) => view.textContent).join();
  return Boolean(words) && words !== before;
};

await page.goto(`${origin}/api/records`);
await page.waitForSelector('.side [aria-current]');
await settle();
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
  await page.waitForFunction((from) => location.pathname !== from, from, { polling: 100 });
  await page.waitForFunction(isOther, before, { timeout: 60_000, polling: 100 }).catch(() => {});
  await settle();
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
await settle();
if (!page.url().endsWith('/create-a-record') || !(await page.evaluate(isWhole)))
  problems.push('Two quick presses leave the page pale or elsewhere.');

// A tool had a place on one page before it got its own.
await page.goto(`${origin}/tools#create_note`);
await page
  .waitForURL('**/tools/create_note', { timeout: 20_000 })
  .catch(() => problems.push('/tools#create_note does not lead to the page of the tool.'));

/** Presses something and notes the height of an element in every frame until it rests. */
const heights = (press, box) =>
  page.evaluate(
    async ([press, box]) => {
      const seen = [];
      // Whoever presses it sees it. Below the screen nothing would move.
      document.querySelector(press).scrollIntoView({ block: 'center', behavior: 'instant' });
      const height = () => Math.round(document.querySelector(box).getBoundingClientRect().height);
      seen.push(height());
      document.querySelector(press).click();
      for (let still = 0; still < 40;) {
        await new Promise(requestAnimationFrame);
        still = height() === seen.at(-1) ? still + 1 : 0;
        if (!still) seen.push(height());
      }
      return seen;
    },
    [press, box],
  );
const moves = (what, seen) => {
  if (seen.length < 4) problems.push(`${what}: the height jumps (${seen.join(', ')})`);
};
await page.goto(`${origin}/api/records/create-a-record`);
await page.waitForSelector('.answer .fold');
await settle();
const wordsOfAnswer = () => page.locator('.answer pre').textContent();
const open = await wordsOfAnswer();
const folds = await page.locator('.answer .fold').count();
for (let at = 0; at < folds; at++) {
  const fold = page.locator('.answer .fold').nth(at);
  await fold.click();
  if ((await wordsOfAnswer()) === open)
    problems.push(`Part ${at + 1} of the answer does not fold.`);
  await fold.click();
  if ((await wordsOfAnswer()) !== open) problems.push(`Part ${at + 1} of the answer stays folded.`);
}
moves('Folding an answer', await heights('.answer .fold', '.answer .t-grow'));
moves('Unfolding an answer', await heights('.answer .fold', '.answer .t-grow'));

await page.goto(origin);
await page.waitForSelector('.try .console');
await settle();
const tab = (at) => `.try > div:first-child .t-segmented > :nth-child(${at} of label, button)`;
moves('Another example', await heights(tab(3), '.try .console > .t-card'));
moves('The first example again', await heights(tab(1), '.try .console > .t-card'));

// The logo moves into the navigation as on tupa.one.
await page.evaluate(() => scrollTo(0, 900));
await page
  .waitForFunction(
    () => {
      const logo = document.querySelector('.logo img').getBoundingClientRect();
      const dock = document.querySelector('.t-dock-nav').getBoundingClientRect();
      return logo.left > dock.left - 60 && logo.right < dock.right;
    },
    undefined,
    { timeout: 20_000, polling: 100 },
  )
  .catch(() => problems.push('The logo does not move into the navigation.'));

// A phone keyboard leaves only the top of the viewport available. The fixed brand
// must disappear behind the search sheet and the input and dismiss button must fit.
await page.setViewportSize({ width: 390, height: 844 });
await page.keyboard.press('/');
await page.waitForSelector('#dev-search .found input');
await page.evaluate(() => {
  Object.defineProperty(visualViewport, 'height', { configurable: true, value: 350 });
  visualViewport.dispatchEvent(new Event('resize'));
});
await settle();
const visible = await page.evaluate(() => {
  const fits = (element) => {
    const { top, bottom, right } = element.getBoundingClientRect();
    return top >= 0 && bottom <= visualViewport.height && right <= innerWidth;
  };
  return (
    getComputedStyle(document.querySelector('.logo')).visibility === 'hidden' &&
    document.activeElement.matches('.found input') &&
    ['.find-title button', '.found input', '.find-links'].every((selector) =>
      fits(document.querySelector(selector)),
    )
  );
});
if (!visible) problems.push('The keyboard or logo covers the search sheet.');
await page.fill('.found input', 'record');
await page.waitForSelector('.find-links a');
await page.click('.find-title button');
await page.waitForSelector('#dev-search[open]', { state: 'hidden' });
if (!(await page.locator('.logo').isVisible()))
  problems.push('The logo did not return after search.');

await browser.close();
server.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(
  `${STEPS.length} changes of page. The logo, the toolbar and the menus stayed, and every part unfolds again.`,
);
