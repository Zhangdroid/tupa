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
const DRIFT = { frames: 40 };
/** Nothing moves, so no frame is drawn or waited for in this many milliseconds. */
const STILL = { rest: 1500 };
/** Something moves every 2.4 seconds, and nothing in between. Slow drawing makes each move longer. */
const NOW_AND_THEN = { rest: 500 };
/** The pages, and what each may do while nobody touches it. */
const SITES = {
  'apps/site/dist': {
    '/': DRIFT,
    '/#agents': NOW_AND_THEN,
    '/docs.html': STILL,
    '/apps.html': STILL,
    '/privacy.html': STILL,
    '/404.html': STILL,
  },
  'apps/dev/dist': { '/': STILL },
  'dist/demo': { '/': DRIFT, '/settings': STILL, '/trip/': STILL },
};
/** Entrances and films that play once are over by then. */
const PATIENCE = 20_000;

const browser = await chromium.launch({
  executablePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];

async function look(origin, path, { frames, rest }, inDemo) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const waiting = new Set();
    let since = performance.now();
    let longest = 0;
    let drawn = 0;
    // A frame that was asked for and is late is no rest.
    const resting = () => (waiting.size ? 0 : performance.now() - since);
    const [ask, cancel] = [requestAnimationFrame, cancelAnimationFrame].map((one) =>
      one.bind(window),
    );
    const done = (id) => {
      if (waiting.delete(id)) since = performance.now();
    };
    window.requestAnimationFrame = (draw) => {
      longest = Math.max(longest, resting());
      const id = ask((now) => {
        drawn++;
        try {
          draw(now);
        } finally {
          done(id);
        }
      });
      waiting.add(id);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      cancel(id);
      done(id);
    };
    window.quiet = {
      read: () => ({ drawn, longest: Math.max(longest, resting()) }),
      restart() {
        longest = 0;
        since = performance.now();
      },
    };
  });
  await page.goto(`${origin}${path}`);
  // The demo first starts its own server. Before that, nothing is there to move.
  if (inDemo) await page.locator('.ta-demo:enabled').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.quiet.restart());
  const until = Date.now() + PATIENCE;
  let least = Infinity;
  let longest = 0;
  let last = await page.evaluate(() => window.quiet.read());
  while ((frames ? least > frames : longest < rest) && Date.now() < until) {
    await page.waitForTimeout(1500);
    const now = await page.evaluate(() => window.quiet.read());
    least = Math.min(least, Math.round((now.drawn - last.drawn) / 1.5));
    longest = now.longest;
    last = now;
  }
  if (frames && least > frames)
    problems.push(`${path}: draws ${least} frames a second while nobody touches it, not ${frames}`);
  if (rest && longest < rest)
    problems.push(
      `${path}: rests for ${Math.round(longest)} ms at most while nobody touches it, not ${rest}`,
    );
  await context.close();
}

try {
  for (const [folder, pages] of Object.entries(SITES)) {
    if (!existsSync(folder)) throw Error(`${folder} is not built.`);
    const { origin, close } = await serveApps(folder);
    // One after the other: side by side they would share the processor and draw fewer frames.
    for (const [path, allowed] of Object.entries(pages))
      await look(origin, path, allowed, folder === 'dist/demo');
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
