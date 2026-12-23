// Opens built pages, leaves them alone and counts the frames they still draw. A page that keeps
// drawing makes the whole computer slow and warm, and nobody sees why.
//
//   node scripts/build-web.mjs --demo && pnpm --filter @tupa/site build && node scripts/verify/quiet.mjs
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';
import { serveApps } from './serve.mjs';

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');

/** Frames a second for a picture that drifts by itself. Half of what a screen shows is enough. */
const DRIFT = 40;
/** The pages, and how many frames a second each may draw while nobody touches it. */
const SITES = {
  'apps/site/dist': {
    '/': DRIFT,
    '/#agents': 0,
    '/docs.html': 0,
    '/privacy.html': 0,
    '/404.html': 0,
  },
  'apps/dev/dist': { '/': 0 },
  'dist/demo': { '/': DRIFT, '/settings': 0, '/trip/': 0 },
};
/** Entrances and films that play once are over by then. */
const PATIENCE = 20_000;

const browser = await chromium.launch({
  executablePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];

async function look(origin, path, most, inDemo) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.framesDrawn = 0;
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) =>
      ask((now) => {
        window.framesDrawn++;
        draw(now);
      });
  });
  await page.goto(`${origin}${path}`);
  // The demo first starts its own server. Before that, nothing is there to move.
  if (inDemo) await page.locator('.ta-demo:enabled').waitFor({ timeout: 60_000 });
  let least = Infinity;
  const until = Date.now() + PATIENCE;
  await page.waitForTimeout(3000);
  while (least > most && Date.now() < until) {
    const before = await page.evaluate(() => window.framesDrawn);
    await page.waitForTimeout(1500);
    const frames = (await page.evaluate(() => window.framesDrawn)) - before;
    least = Math.min(least, Math.round(frames / 1.5));
  }
  if (least > most)
    problems.push(`${path}: draws ${least} frames a second while nobody touches it, not ${most}`);
  await context.close();
}

try {
  for (const [folder, pages] of Object.entries(SITES)) {
    if (!existsSync(folder)) throw Error(`${folder} is not built.`);
    const { origin, close } = await serveApps(folder);
    // One after the other: side by side they would share the processor and draw fewer frames.
    for (const [path, most] of Object.entries(pages))
      await look(origin, path, most, folder === 'dist/demo');
    close();
  }
} finally {
  await browser.close();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Every page rests while nobody touches it.');
