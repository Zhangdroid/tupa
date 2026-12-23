// Goes from the start page into every app and back, and says what does not stay where it was: the mark,
// the assistant and the person are at the top of every app, and nobody should see that these are two.
//
//   node scripts/verify/crossing.mjs trip     only this app
//
//   node scripts/build-web.mjs --demo && node scripts/verify/crossing.mjs
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';
import { serveApps } from './serve.mjs';

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
const installed = JSON.parse(readFileSync('dist/demo/apps.json', 'utf8')).map(({ path }) => path);
const names = process.argv.slice(2).filter((name) => installed.includes(name));
const apps = names.length ? names : installed;
const SIZES = [
  { width: 390, height: 844 },
  { width: 1440, height: 789 },
  { width: 2560, height: 1300 },
];
/** The word goes up a little to make room for the day below it. Everything else stands still, but the mark
 *  turns into the icon of the other app. */
const STAYS = ['mark', 'ask', 'face'];
const problems = [];

/** Runs in each new page and notes how the change from the page before went. */
const watch = () =>
  addEventListener('pagereveal', ({ viewTransition }) => {
    const root = document.documentElement;
    window.crossing = { changed: Boolean(viewTransition) };
    // `finished` also comes when the browser gives up, and then the page is empty until the app is there.
    void viewTransition?.finished.then(() => {
      window.crossing.early = 'arriving' in root.dataset;
      window.crossing.over = true;
    });
  });
const places = () =>
  Object.fromEntries(
    [...document.querySelectorAll('[data-stays]')].map((part) => {
      const { x, y, width } = part.getBoundingClientRect();
      return [part.dataset.stays, [x, y, width].map(Math.round).join()];
    }),
  );

const site = await serveApps('dist/demo');
const browser = await chromium.launch({
  executablePath,
  // The glass is drawn, because it comes and goes while the page changes.
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** An entrance scales the part, so it is measured once that is over. */
const settled = (page) =>
  page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-stays]')].every((one) => !one.getAnimations().length),
    null,
    { polling: 100 },
  );

async function cross(app, viewport) {
  const problems = [];
  const context = await browser.newContext({ viewport, locale: 'en-US' });
  await context.route(
    (url) => url.origin !== site.origin && url.protocol.startsWith('http'),
    (route) => route.abort(),
  );
  await context.addInitScript(watch);
  const page = await context.newPage();
  const link = `a[href="/${app}/"]`;
  const start = '.ta-brand a[href="/"]';
  await page.goto(`${site.origin}/`);
  await page.waitForSelector(link, { timeout: 60_000 });
  await page.waitForSelector('[data-stays="ask"]', { timeout: 60_000 });
  await settled(page);
  let before = await page.evaluate(places);
  for (const [press, there, way] of [
    [link, '.a-home [data-stays="ask"]', `/ to /${app}/`],
    [start, `${link}, .ta-brand [data-stays="ask"]`, `/${app}/ to /`],
  ]) {
    const where = `${way} at ${viewport.width} pixels`;
    // Not with the pointer: it would scroll the page first.
    await page
      .locator(press)
      .first()
      .evaluate((one) => one.click());
    await page.waitForURL((url) => url.pathname === (press === link ? `/${app}/` : '/'));
    await page.waitForSelector(there, { timeout: 60_000 });
    await page
      .waitForFunction(() => window.crossing?.over || window.crossing?.changed === false, null, {
        timeout: 30_000,
        polling: 100,
      })
      .catch(() => problems.push(`${where}: the change never ends`));
    const { changed, early } = await page.evaluate(() => window.crossing);
    if (!changed) problems.push(`${where}: the page changes at once`);
    if (early) problems.push(`${where}: the old page goes before the new one is there`);
    await settled(page);
    const after = await page.evaluate(places);
    for (const name of STAYS)
      if (!after[name] || before[name] !== after[name])
        problems.push(`${where}: “${name}” goes from ${before[name]} to ${after[name]}`);
    const mark = await page.locator('[data-stays="mark"]').getAttribute('src');
    const own = press === link ? `/${app}/icon.svg` : '/icon.svg';
    if (mark !== own) problems.push(`${where}: the mark is ${mark} instead of ${own}`);
    if (await page.locator('[data-stands-for]').count())
      problems.push(`${where}: a stand-in is left on the page`);
    before = after;
  }
  await context.close();
  return problems;
}

/** Chrome gives up a change that takes longer than four seconds, as on a busy computer. A fault is there each time. */
async function crossAgain(app, viewport) {
  let found = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    found = await cross(app, viewport);
    if (!found.length) return;
  }
  problems.push(...found);
}

// One after the other: side by side they draw so slowly on GitHub that Chrome gives up each change.
for (const app of apps) for (const size of SIZES) await crossAgain(app, size);
await browser.close();
site.close();
for (const problem of problems) console.log(problem);
if (problems.length) process.exit(1);
console.log(`The top of the page stays between the start page and ${apps.join(', ')}.`);
