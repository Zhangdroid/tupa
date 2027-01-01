// Takes the pictures that a link to the demo shows where people post it.
//
//   node scripts/build-web.mjs --demo && node scripts/ops/demo-previews.mjs
//
// It opens the first screen of each app in the demo and writes services/demo/public/preview.jpg and
// preview-<path>.jpg. Photos come from the network. Look at the pictures before you commit them.
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { findBrowser } from '../verify/browser.mjs';
import { serveApps } from '../verify/serve.mjs';

const { origin, close } = await serveApps('dist/demo');
const browser = await chromium.launch({
  executablePath: findBrowser(),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
// A post shows the card small, so the page is a small window drawn larger.
const page = await browser.newPage({
  viewport: { width: 960, height: 504 },
  deviceScaleFactor: 1.25,
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
  reducedMotion: 'reduce',
});
const apps = JSON.parse(readFileSync('dist/demo/apps.json', 'utf8'));
for (const path of ['', ...apps.map(({ path }) => path)]) {
  await page.goto(`${origin}/${path && `${path}/`}`);
  await page.locator('.ta-demo:enabled').waitFor({ state: 'attached', timeout: 60_000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(6000);
  // What floats over the page would cover its words here. The title of the card says it is a demo.
  await page.addStyleTag({ content: '.ta-demo, .t-dock, .t-add { display: none !important }' });
  // Its glass is drawn apart from it, and only again when the page changes.
  await page.setViewportSize({ width: 960, height: 505 });
  await page.setViewportSize({ width: 960, height: 504 });
  await page.waitForTimeout(3000);
  const file = `services/demo/public/preview${path && `-${path}`}.jpg`;
  await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
  console.log(file);
}
await browser.close();
close();
