// Scrolls every kind of page of the built web apps, opens the next page and the settings, and measures
// how long the browser is busy for each frame. A frame that takes too long is dropped, and people feel
// that a page sticks.
//
//   node scripts/build-web.mjs --demo && pnpm check:speed
//   pnpm check:speed trip                    only this app
//   pnpm check:speed sample                  the start of a new app, once it is built
//   pnpm check:speed trip --pages '?trip='   only pages with this in their address
//
// A computer without a graphics card would draw for so long that nothing else could be measured. So once
// a page stands, its pictures are only counted, not drawn: how many times a frame fills the screen says
// what the graphics chip has to do. The time is that of scripts, styles, layout and painting. It is
// compared with a list that every computer lays out first, so a slow one gives the same result.
// docs/testing/speed.md says what this cannot see and how to look at phones.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';
import { serveApps } from './serve.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { pages: { type: 'string' }, root: { type: 'string', default: 'dist/demo' } },
});
const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
if (!existsSync(values.root)) throw Error(`${values.root} is not built.`);

/**
 * The most a page may take. The milliseconds are those of a computer that needs REFERENCE for
 * the list below, whichever one runs this. A screen with 120 frames a second leaves 8.3 for each,
 * one with 60 leaves 16.7.
 */
const MOST = {
  /** Half of all frames are ready within this many milliseconds. */
  usual: 8.3,
  /** Nine of ten are. */
  slow: 12,
  /** How often one frame fills the whole screen, all layers of glass and pictures together. What the
   * heaviest sheet needs today, and a little more. */
  fills: 45,
  /** The longest time in which the page answers nothing while another page or a sheet opens. */
  opens: 150,
};
const REFERENCE = 8.3;
/** Something else on the computer only ever makes it slower, so the best of these counts. */
const TRIES = 3;

const SIZES = [
  { width: 390, height: 844 },
  { width: 1440, height: 789 },
];
const FRAMES = 160;

const installed = JSON.parse(readFileSync(join(values.root, 'apps.json'), 'utf8')).map(
  ({ path }) => path,
);
const folders = new Map(installed.map((path) => [path, join(values.root, path)]));
// The start of a new app is no app, so it is never among those of the demo.
folders.set('sample', resolve('scripts/new-app/template/dist/client'));
folders.set('home', resolve(values.root));
const apps = positionals.length ? positionals : ['home', ...installed];
for (const app of apps)
  if (!existsSync(folders.get(app) ?? '')) throw Error(`${app} is not built.`);

const { origin, close } = await serveApps(values.root, folders);
const browser = await chromium.launch({
  executablePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Runs in the page before its own scripts. */
function watch() {
  const speed = { counting: false, fills: 0, first: 0, blocked: 0 };
  window.speed = speed;
  // What a page does for a frame begins with the news that it scrolled, or with the first callback.
  const begin = () => (speed.first ||= performance.now());
  addEventListener('scroll', begin, true);
  const ask = requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (draw) =>
    ask((now) => {
      begin();
      draw(now);
    });
  const replace = (kind, name, instead) => {
    const real = kind.prototype[name];
    kind.prototype[name] = function (...values) {
      return speed.counting ? instead(this, values) : real.apply(this, values);
    };
  };
  const areas = new WeakMap();
  for (const kind of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const { viewport } = kind.prototype;
    kind.prototype.viewport = function (x, y, width, height) {
      areas.set(this, width * height);
      viewport.call(this, x, y, width, height);
    };
    for (const name of [
      ...['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'],
    ])
      if (name in kind.prototype)
        replace(kind, name, (gl) => {
          speed.fills += areas.get(gl) ?? gl.canvas.width * gl.canvas.height;
        });
    replace(kind, 'clear', () => {});
  }
  replace(WebGL2RenderingContext, 'blitFramebuffer', () => {});
  replace(CanvasRenderingContext2D, 'drawImage', () => {});
  new PerformanceObserver((list) => {
    for (const { duration } of list.getEntries()) speed.blocked = Math.max(speed.blocked, duration);
  }).observe({ type: 'longtask' });
}

/** An empty page beside the others, only to find out how fast this computer is just now. */
const blank = await browser.newPage();
await blank.setContent(
  `<ul>${'<li><b>A line</b> <span>with some words</span></li>'.repeat(600)}</ul>`,
);
/** How long it takes to lay out a list that is always the same. Counting alone says too little. */
const pace = () =>
  blank.evaluate(() => {
    const list = document.querySelector('ul');
    const times = Array.from({ length: 41 }, (_, at) => {
      const start = performance.now();
      list.style.cssText = `width: ${300 + at}px; font-size: ${15 + (at % 2)}px`;
      for (const one of list.children) one.dataset.at = String(at);
      const height = list.offsetHeight;
      return height && performance.now() - start;
    });
    return times.toSorted((a, b) => a - b)[20];
  });

/** Scrolls down and up again, one step for each frame. */
const scroll = (page) =>
  page.evaluate(async (count) => {
    const part = document.querySelector('dialog[open] .t-sheet-body') ?? document.documentElement;
    const way = part.scrollHeight - part.clientHeight;
    if (way < 40) return undefined;
    const step = Math.min(28, way / 20);
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    // It arrives once the browser has laid out and painted what the frame changed.
    const painted = () =>
      new Promise((done) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = done;
        port2.postMessage(0);
      });
    const screen = innerWidth * innerHeight * devicePixelRatio ** 2;
    const [times, fills] = [[], []];
    const go = (top) => part.scrollTo({ top, behavior: 'instant' });
    go(0);
    await frame();
    for (let i = 0, y = 0, down = true; i < count; i++) {
      if (down ? y + step > way : y - step < 0) down = !down;
      y += down ? step : -step;
      window.speed.first = 0;
      go(y);
      // A page that glides there would not be where the frame needs it.
      if (Math.abs(part.scrollTop - y) > 2) throw Error(`It is at ${part.scrollTop}, not at ${y}.`);
      const before = window.speed.fills;
      await frame();
      const { first } = window.speed;
      await painted();
      times.push(performance.now() - first);
      fills.push((window.speed.fills - before) / screen);
    }
    const at = (list, share) =>
      list.toSorted((a, b) => a - b)[Math.floor((list.length - 1) * share)];
    return { usual: at(times, 0.5), slow: at(times, 0.9), fills: at(fills, 0.9) };
  }, FRAMES);

/** How long the page is blocked at most while a click brings something new. */
const opening = async (page, click) => {
  await page.evaluate(() => (window.speed.blocked = 0));
  await click();
  await page.waitForTimeout(1500);
  return page.evaluate(() => window.speed.blocked);
};

const isPage = (app, { pathname }) =>
  app === 'home'
    ? ![...installed, 'sample'].some((one) => pathname.startsWith(`/${one}/`))
    : pathname.startsWith(`/${app}/`);
/** Two trips or two days are the same kind of page, a trip and its money are not. */
const kindOf = (app, { pathname, searchParams }) =>
  app === 'home'
    ? pathname
    : `${pathname.split('/').filter(Boolean).length} ${searchParams.get('view') ?? ''}`;

async function visit(address, size, look) {
  const context = await browser.newContext({ locale: 'en-US', viewport: size });
  await context.route(
    (url) => url.origin !== origin && url.protocol.startsWith('http'),
    (route) => route.abort(),
  );
  await context.addInitScript(watch);
  const page = await context.newPage();
  try {
    await page.goto(origin + address);
    await page.locator('.ta-demo:enabled').waitFor({ state: 'attached', timeout: 60_000 });
    // Entrances play once, and a picture gets its programs ready.
    await page.waitForTimeout(3000);
    await page.evaluate(() => (window.speed.counting = true));
    await page.waitForTimeout(300);
    return await look(page);
  } finally {
    await context.close();
  }
}

const problems = [];
/** Where the pages seen so far lead. */
const links = new Set();
const shown = (value) => (value === undefined ? '-' : value.toFixed(1)).padStart(7);

/** Measures until everything is within its limit, or keeps the best of every try. */
async function check(name, address, size, look) {
  let best;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const now = await visit(address, size, async (page) => {
      const before = await pace();
      const { fills, ...times } = (await look(page)) ?? {};
      const scale = REFERENCE / ((before + (await pace())) / 2);
      for (const link of await page
        .locator('a[href]')
        .evaluateAll((all) => all.map(({ href }) => href)))
        links.add(link);
      return {
        ...(fills !== undefined && { fills }),
        ...Object.fromEntries(Object.entries(times).map(([key, time]) => [key, time * scale])),
      };
    });
    best = Object.fromEntries(
      Object.entries(now).map(([key, value]) => [key, Math.min(value, best?.[key] ?? Infinity)]),
    );
    if (Object.entries(best).every(([key, value]) => value <= MOST[key])) break;
  }
  const where = `${name}, ${size.width} wide`;
  if (!Object.keys(best).length) return;
  console.log(
    `${Object.keys(MOST)
      .map((key) => shown(best[key]))
      .join('')}  ${where}`,
  );
  const say = {
    usual: (value) => `half of all frames take ${value} ms or more while it scrolls`,
    slow: (value) => `every tenth frame takes ${value} ms or more while it scrolls`,
    fills: (value) => `one frame fills the screen ${value} times while it scrolls`,
    opens: (value) => `it answers nothing for ${value} ms while something opens`,
  };
  for (const [key, value] of Object.entries(best))
    if (value > MOST[key])
      problems.push(`${where}: ${say[key](value.toFixed(1))}, at most ${MOST[key]} is allowed`);
}

try {
  console.log(
    Object.keys(MOST)
      .map((key) => key.padStart(7))
      .join(''),
  );
  for (const app of apps) {
    const start = app === 'home' ? '/' : `/${app}/`;
    /** Every kind of page that links lead to from the first one. */
    const pages = new Map([[kindOf(app, new URL(start, origin)), start]]);
    for (const address of pages.values()) {
      // The first one shows where the others are.
      if (address === start || address.includes(values.pages ?? ''))
        for (const size of SIZES) await check(address, address, size, scroll);
      for (const url of [...links].map((link) => new URL(link)))
        if (url.origin === origin && isPage(app, url) && !pages.has(kindOf(app, url)))
          pages.set(kindOf(app, url), url.pathname + url.search);
    }
    if (values.pages) continue;
    const [phone] = SIZES;
    const inside = (page) => page.locator(`main a[href^="${start}"], main a[href^="?"]`).first();
    if (app !== 'home' && (await visit(start, phone, (page) => inside(page).count())))
      await check(`${start} to the next page`, start, phone, async (page) => ({
        opens: await opening(page, () => inside(page).click()),
      }));
    const settings = (page) => page.getByRole('button', { name: 'Settings', exact: true }).first();
    if (await visit(start, phone, (page) => settings(page).count()))
      await check(`${start} settings`, start, phone, async (page) => ({
        opens: await opening(page, () => settings(page).click()),
        ...(await scroll(page)),
      }));
  }
} finally {
  await browser.close();
  close();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Every page keeps up with the screen.');
