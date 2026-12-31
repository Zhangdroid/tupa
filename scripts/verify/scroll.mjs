// Scrolls sheets and pages while their scripts are busy, and compares what a person sees meanwhile
// with what is there once the scripts have caught up. Whatever does not move together shows as a
// difference, such as words that leave their card.
//
//   node scripts/build-web.mjs --demo && node scripts/verify/scroll.mjs
//   node scripts/verify/scroll.mjs trip home       only these
//   node scripts/verify/scroll.mjs --pictures /tmp/scroll
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';
import { serveApps } from './serve.mjs';

const { values, positionals: apps } = parseArgs({
  allowPositionals: true,
  options: { pictures: { type: 'string' }, root: { type: 'string', default: 'dist/demo' } },
});
const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
if (!existsSync(values.root)) throw Error(`${values.root} is not built.`);
if (values.pictures) mkdirSync(values.pictures, { recursive: true });

/** The way of one scroll, in pixels. Glass is drawn this far beyond the edge, see `OV` in the renderer. */
const WAY = 90;
/** How long the scripts are busy. A slow computer shows nothing of the scroll in the first of these. */
const BUSY = [1500, 5000, 12_000];
/** The share of the picture that may differ, in percent. The toolbar bends what moves below it. */
const MOST = 2;

const installed = JSON.parse(readFileSync(join(values.root, 'apps.json'), 'utf8'));
/** Each entry is a page, with a link to follow from there or the button that opens a sheet. */
const PLACES = [
  { app: 'home', path: '/' },
  { app: 'home', path: '/', width: 1280 },
  { app: 'home', path: '/settings' },
  { app: 'home', path: '/data' },
  ...installed.map(({ path: app }) => ({ app, path: `/${app}/`, opens: 'Settings' })),
  { app: 'trip', path: '/trip/', opens: 'Settings', dark: true },
  { app: 'trip', path: '/trip/', opens: 'Settings', width: 1440, height: 789 },
  { app: 'trip', path: '/trip/' },
  { app: 'trip', path: '/trip/', follows: 'a[href*="view="]' },
  { app: 'trip', path: '/trip/', follows: 'a[href*="view="]', width: 1280 },
].filter(({ app }) => !apps.length || apps.includes(app));

const { origin, close } = await serveApps(values.root);
const browser = await chromium.launch({
  executablePath,
  args: [
    ...['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    // As on a sharp screen, where the browser scrolls every part by itself.
    '--enable-prefer-compositing-to-lcd-text',
  ],
});
const problems = [];

async function look({ path, follows, opens, dark, width = 390, height = 640 }, busy) {
  const name = [path, follows && 'one trip', opens, dark && 'dark', width]
    .filter(Boolean)
    .join(' ');
  const problems = [];
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width, height },
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: 'reduce',
  });
  await context.route(
    (url) => url.origin !== origin && url.protocol.startsWith('http'),
    (route) => route.abort(),
  );
  const page = await context.newPage();
  await page.goto(`${origin}${path}`);
  await page.locator('.ta-demo:enabled').waitFor({ state: 'attached', timeout: 60_000 });
  if (follows) await page.locator(follows).first().click();
  // The days of a trip come in once its scripts see the scroll, so they are late on purpose.
  // The note of the demo makes room for them at that moment.
  await page.addStyleTag({
    content: '.day-rail, :root:has(.day-rail) .ta-demo { visibility: hidden !important }',
  });
  if (opens) {
    await page.getByRole('button', { name: opens, exact: true }).first().click();
    await page.locator('dialog[open]').waitFor();
  }
  await page.waitForTimeout(2500);

  // The browser sends these pictures by itself, also while the page is busy.
  const session = await context.newCDPSession(page);
  let picture;
  let came = 0;
  session.on('Page.screencastFrame', ({ data, sessionId }) => {
    picture = data;
    came = Date.now();
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await session.send('Page.startScreencast', { format: 'png' });
  /** Waits for the last picture. A slow computer sends the first one late, and nothing more at rest. */
  const settled = async () => {
    const since = Date.now();
    // Two frames, so that everything had its chance to follow.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    while (!picture || Date.now() - Math.max(came, since) < 1000) {
      if (Date.now() - since > 30_000) {
        if (picture) break;
        throw Error(`The browser sent no picture of ${name}.`);
      }
      await page.waitForTimeout(100);
    }
    return picture;
  };
  for (const way of [WAY, -WAY]) {
    const start = await settled();
    const moved = await page.evaluate(
      async ({ way, busy }) => {
        const part =
          document.querySelector('dialog[open] .t-sheet-body') ?? document.documentElement;
        const from = part.scrollTop;
        part.scrollTo({ top: from + way, behavior: 'smooth' });
        for (let frame = 0; frame < 2; frame++)
          await new Promise((done) => requestAnimationFrame(done));
        await new Promise((done) => setTimeout(done));
        const end = performance.now() + busy;
        while (performance.now() < end);
        window.scrolledFrom = from;
        return part.scrollHeight - part.clientHeight >= Math.abs(way);
      },
      { way, busy },
    );
    const meanwhile = picture;
    if (!moved) throw Error(`${name} is too short to scroll.`);
    const after = await settled();
    const share = (one, other) =>
      page.evaluate(
        async (both) => {
          const [a, b] = await Promise.all(
            both.map(async (data) => {
              const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
              const image = await createImageBitmap(new Blob([bytes]));
              const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
              canvas.drawImage(image, 0, 0);
              return canvas.getImageData(0, 0, image.width, image.height).data;
            }),
          );
          let other = 0;
          for (let i = 0; i < a.length; i += 4)
            if (Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c] - b[i + c]))) > 10) other++;
          return (other / (a.length / 4)) * 100;
        },
        [one, other],
      );
    if ((await share(start, meanwhile)) < MOST) {
      await context.close();
      return undefined;
    }
    const apart = await share(meanwhile, after);
    const side = way > 0 ? 'down' : 'up';
    console.log(`${name}, ${side}: ${apart.toFixed(2)} % apart`);
    if (values.pictures)
      for (const [kind, data] of Object.entries({ meanwhile, after }))
        writeFileSync(
          join(values.pictures, `${name.replace(/\W+/g, '-')}-${side}-${kind}.png`),
          Buffer.from(data, 'base64'),
        );
    if (apart > MOST)
      problems.push(`${name}, ${side}: ${apart.toFixed(1)} % of the picture is behind the scroll`);
  }
  await context.close();
  return problems;
}

try {
  for (const place of PLACES) {
    // A picture that appears just then differs too, so whatever is found has to be there twice.
    let doubts = 0;
    let last;
    for (const busy of [...BUSY, BUSY.at(-1)]) {
      const found = await look(place, busy);
      if (!found) continue;
      last = found;
      if (!found.length || ++doubts > 1) break;
    }
    problems.push(
      ...(last ?? [
        `${place.path} did not scroll while its scripts were busy, so nothing is known`,
      ]),
    );
  }
} finally {
  await browser.close();
  close();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Everything scrolls together.');
