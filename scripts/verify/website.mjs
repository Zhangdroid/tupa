// Goes from page to page on the built website and films it. The page may only fade from the color
// before to the color after, or show the light of the door between them, and the words of the navigation have to be readable where it ends. From
// page to page of the docs, the logo and the list of pages may not fade or move. It also opens every
// page on a phone, where all words are in sight and none lie on each other.
//
//   pnpm --filter @tupa/site build && node scripts/verify/website.mjs
import { existsSync, globSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';
import { findProblems } from './screen-rules.mjs';

const { values } = parseArgs({
  options: { root: { type: 'string', default: 'services/site/dist' } },
});
const root = resolve(values.root);
if (!existsSync(join(root, 'index.html'))) throw Error('The website is not built.');
const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const name = pathname === '/' ? '/index.html' : extname(pathname) ? pathname : `${pathname}.html`;
  const file = join(root, name);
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

/** Where someone is, and what they press. `reload` stands for the button of the browser. */
const WAYS = [
  ['/docs', 'install'],
  ['/docs/install', 'apps'],
  ['/docs', 'home'],
  ['/privacy', 'docs'],
  ['/apps', 'docs'],
  ['/', 'install'],
  ['/#start', 'docs'],
  ['/#start', 'reload'],
  ['/#what', 'reload'],
];
/** Where each place of the navigation leads. The home page is not one of them, the logo leads there. */
const LINKS = { apps: '/apps', install: '/install', docs: '/docs' };
const problems = [];

const luminance = (r, g, b) => {
  const [x, y, z] = [r, g, b].map((v) =>
    v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
};
const reader = await browser.newPage();
/** The color of the page in a picture, at its left edge halfway down where no content is. */
const pageColor = (picture) =>
  reader.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(1, 1).getContext('2d');
    canvas.drawImage(image, 0, -Math.round(image.height * 0.6));
    return [...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, picture);

/** How much a part of a picture stands out from its ground, as the spread of its brightness. */
const contrast = (picture, box) =>
  reader.evaluate(
    async ([data, { x, y, width, height }]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(width, height).getContext('2d');
      canvas.drawImage(image, -x, -y);
      const { data: points } = canvas.getImageData(0, 0, width, height);
      const values = Array.from({ length: width * height }, (_, i) => points[i * 4 + 1]);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
    },
    [picture, box],
  );

/** What stands on both pages of the docs. */
const FRAME = { logo: '.logo', list: '.contents .t-path-nav > section:nth-of-type(1)' };

async function stay(colorScheme) {
  const context = await browser.newContext({
    colorScheme,
    viewport: { width: 1000, height: 640 },
  });
  const page = await context.newPage();
  await page.goto(`${origin}/docs/trip`);
  await page.waitForSelector('[data-arrived]', { state: 'attached' });
  await page.waitForTimeout(900);
  const boxes = () =>
    page.evaluate(
      (frame) =>
        Object.entries(frame).map(([name, selector]) => {
          const box = document.querySelector(selector).getBoundingClientRect();
          return [
            name,
            Object.fromEntries(
              ['x', 'y', 'width', 'height'].map((side) => [side, Math.round(box[side])]),
            ),
          ];
        }),
      FRAME,
    );
  const before = await boxes();
  const session = await context.newCDPSession(page);
  const frames = [];
  session.on('Page.screencastFrame', ({ data, sessionId }) => {
    frames.push(data);
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await session.send('Page.startScreencast', { format: 'png' });
  await page.click('.contents a[href$="/docs/data"]');
  await page.waitForFunction(
    () =>
      location.pathname.endsWith('/docs/data') &&
      document.querySelector('.contents [aria-current=page]')?.pathname === location.pathname,
  );
  await page.waitForTimeout(2000);
  await session.send('Page.stopScreencast');
  const after = await boxes();
  if (JSON.stringify(before) !== JSON.stringify(after))
    problems.push(
      `docs, ${colorScheme}: the frame moves from ${JSON.stringify(before)} to ${JSON.stringify(after)}`,
    );
  for (const [name, box] of before) {
    const seen = [];
    for (const frame of frames) seen.push(await contrast(frame, box));
    const least = Math.min(...seen);
    if (least < Math.min(seen[0], seen.at(-1)) * 0.8)
      problems.push(
        `docs, ${colorScheme}: the ${name} fades from ${seen[0].toFixed(0)} to ${least.toFixed(0)} on the way`,
      );
  }
  await context.close();
}

/** A visitor learns what Tupa is before the page offers anything or says where it lives. */
async function story() {
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
  await page.goto(origin);
  await page.waitForSelector('[data-arrived]', { state: 'attached' });
  const offers = () => page.evaluate(() => !document.querySelector('.actions').inert);
  if (await offers()) problems.push('The first screen already has buttons');
  await page.evaluate(() => scrollTo({ top: innerHeight * 1.1, behavior: 'instant' }));
  // The arch builds first, which takes a computer without a graphics card a while.
  await page.waitForFunction(() => !document.querySelector('.actions').inert).catch(() => {});
  if (!(await offers())) problems.push('The second screen has no buttons');
  const parts = await page.evaluate(() =>
    [...document.querySelectorAll('section')].map((s) => s.id),
  );
  if (parts[0] !== 'what') problems.push(`The page starts with ${parts[0]}, not with what Tupa is`);
  await page.close();
}

/** The part that says what Tupa is follows the scroll both ways, and stands complete without motion. */
async function what() {
  const things = ['.phone', '.small-house', '.talks'];
  const at = (page, part) =>
    page.evaluate((part) => {
      const section = document.querySelector('#what');
      const room = section.offsetHeight - section.firstElementChild.offsetHeight;
      const { top } = section.getBoundingClientRect();
      scrollTo({ top: top + scrollY + room * part, behavior: 'instant' });
    }, part);
  const seen = (page) =>
    page.evaluate(
      (things) =>
        things.map((one) => getComputedStyle(document.querySelector(`#what ${one}`)).opacity > 0.9),
      things,
    );
  for (const viewport of [
    { width: 1000, height: 640 },
    { width: 390, height: 700 },
  ]) {
    const where = `what Tupa is, ${viewport.width} wide`;
    const page = await browser.newPage({ viewport });
    page.on('pageerror', (error) => problems.push(`${where}: ${error.message}`));
    page.on('console', (one) => {
      if (one.type() === 'error') problems.push(`${where}: ${one.text()}`);
    });
    await page.goto(`${origin}/#what`);
    await page.waitForSelector('#what[data-story]');
    // Safari plays it only from memory, because Cloudflare does not hand out parts of a file.
    await page
      .waitForFunction(() => {
        const film = document.querySelector('#what video');
        return film.src.startsWith('blob:') && film.currentTime > 0.2;
      })
      .catch(() => problems.push(`${where}: its film does not play`));
    for (const [part, wanted] of [
      [0, [true, false, false]],
      [0.57, [true, true, false]],
      [1, [true, true, true]],
      [0, [true, false, false]],
    ]) {
      await at(page, part);
      const isRight = async () => String(await seen(page)) === String(wanted);
      for (let tries = 0; tries < 60 && !(await isRight()); tries++) await page.waitForTimeout(250);
      if (!(await isRight()))
        problems.push(`${where}: at ${part} it shows ${await seen(page)}, not ${wanted}`);
      // Whatever is said has to stay clear of the navigation.
      const [words, nav] = await page.evaluate(() => [
        [...document.querySelectorAll('#what li > div')]
          .filter((one) => getComputedStyle(one).opacity > 0.5)
          .map((one) => one.getBoundingClientRect().bottom),
        document.querySelector('.t-dock').getBoundingClientRect().top,
      ]);
      const end = nav > viewport.height / 2 ? nav : viewport.height;
      if (words.some((bottom) => bottom > end + 1))
        problems.push(`${where}: at ${part} its words end below ${end}`);
    }
    const lines = await page.evaluate(() => {
      const title = document.querySelector('#what h2');
      return title.offsetHeight / parseFloat(getComputedStyle(title).lineHeight);
    });
    if (lines > 2.2) problems.push(`${where}: its headline takes ${lines.toFixed(1)} lines`);
    await page.close();
  }
  const calm = await browser.newPage({ reducedMotion: 'reduce' });
  await calm.goto(`${origin}/#what`);
  await calm.waitForTimeout(500);
  if ((await seen(calm)).includes(false))
    problems.push('what Tupa is: not complete without motion');
  await calm.close();
}

/** Right after a release the files of a page can be missing for a moment. It comes back by itself, or gives up. */
async function bare() {
  for (const [kind, missing] of [
    ['stylesheet', 2],
    ['script', 2],
    ['stylesheet', Infinity],
  ]) {
    const page = await browser.newPage();
    let loads = 0;
    page.on('request', (request) => (loads += request.isNavigationRequest() ? 1 : 0));
    await page.route('**/assets/**', (route) =>
      route.request().resourceType() === kind && loads <= missing
        ? route.fulfill({ status: 404, contentType: 'text/html', body: '' })
        : route.continue(),
    );
    await page.goto(`${origin}/install`);
    await page.waitForTimeout(missing === Infinity ? 14_000 : 5000);
    const wanted = missing === Infinity ? 6 : missing + 1;
    if (loads !== wanted)
      problems.push(`Without a ${kind} a page loads ${loads} times, not ${wanted}`);
    await page.close();
  }
}

/** Someone who does nothing is taken to the second screen, and whoever does something is not. */
async function lead(press) {
  const page = await browser.newPage({ viewport: { width: 700, height: 420 } });
  await page.goto(origin);
  await page.waitForSelector('html[data-drawn]', { state: 'attached' });
  if (press) await page.keyboard.press('Shift');
  const moved = page.waitForFunction(() => scrollY > innerHeight * 0.9, null, {
    timeout: press ? 12_000 : 40_000,
  });
  const gone = await moved.then(
    () => true,
    () => false,
  );
  if (gone && press) problems.push('The first screen moves on although someone does something');
  if (!gone && !press) problems.push('The first screen does not lead on to the second');
  await page.close();
}

async function go({ from, press, colorScheme, slow }) {
  const where = `${from} to ${press}, ${colorScheme}${slow ? ', slow network' : ''}`;
  const context = await browser.newContext({
    colorScheme,
    viewport: { width: 1000, height: 640 },
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${where}: ${error.message}`));
  await page.goto(origin + from);
  await page.waitForSelector('[data-arrived]', { state: 'attached' });
  await page.waitForTimeout(900);
  await page.evaluate(() => (window.wasHere = true));
  const session = await context.newCDPSession(page);
  if (slow)
    await context.route('**/assets/**', async (route) => {
      await new Promise((done) => setTimeout(done, 400));
      await route.continue();
    });
  const frames = [];
  session.on('Page.screencastFrame', ({ data, sessionId }) => {
    frames.push(data);
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await session.send('Page.startScreencast', { format: 'png', maxWidth: 250, maxHeight: 160 });
  if (press === 'reload') await page.reload();
  else await page.click(press === 'home' ? '.logo' : `.t-dock-nav a[href="${LINKS[press]}"]`);
  // A busy computer takes its time, so this waits for the new page and then for what fades in.
  await page.waitForFunction(
    () => window.wasHere === undefined && 'arrived' in document.documentElement.dataset,
  );
  await page.waitForTimeout(2500);
  await session.send('Page.stopScreencast');

  const colors = [];
  for (const frame of frames) {
    const color = await pageColor(frame);
    // The light around the door passes here too.
    if (color[0] - color[2] < 24) colors.push(luminance(...color));
  }
  const [low, high] = [Math.min(colors[0], colors.at(-1)), Math.max(colors[0], colors.at(-1))];
  const wrong = colors.filter((color) => color < low - 0.04 || color > high + 0.04);
  if (wrong.length)
    problems.push(
      `${where}: the page flashes to ${wrong[0].toFixed(2)} on its way from ${colors[0].toFixed(2)} to ${colors.at(-1).toFixed(2)}`,
    );
  const marked = await page.evaluate(() =>
    [...document.querySelectorAll('.t-dock-nav a[aria-current]')].map((a) => a.pathname).join(),
  );
  if (marked !== (LINKS[press] ?? '')) problems.push(`${where}: the navigation marks “${marked}”`);
  const left = await page.evaluate(() => Object.keys(document.documentElement.dataset));
  if (left.some((name) => ['door', 'awaits', 'logo'].includes(name)))
    problems.push(`${where}: the change of the page has not ended`);
  const words = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.t-dock-nav a'))
      .color.match(/[\d.]+/g)
      .slice(0, 3)
      .map(Number),
  );
  // Under the navigation is its glass, which has nearly the color of the page.
  const [a, b] = [luminance(...words), colors.at(-1)].toSorted((x, y) => y - x);
  if ((a + 0.05) / (b + 0.05) < 4.5) problems.push(`${where}: the navigation cannot be read`);
  await context.close();
}

/** A model of the docs follows the pointer that drags it, then shows its picture again and draws no more. */
async function turns() {
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
  await page.goto(`${origin}/docs/trip`);
  await page.waitForSelector('[data-arrived]', { state: 'attached' });
  await page.waitForTimeout(900);
  const { x, y, width, height } = await page.locator('header .model').boundingBox();
  await page.mouse.move(x + width * 0.4, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.8, y + height / 2, { steps: 6 });
  const turned = (is) =>
    page.waitForFunction(
      (is) => !!document.querySelector('header .model[data-live]') === is,
      is,
      // A computer without a graphics card draws each frame slowly.
      { timeout: 60_000, polling: 100 },
    );
  await turned(true).catch(() => problems.push('docs/trip: the suitcase does not turn'));
  await page.mouse.up();
  await page.mouse.move(5, 5);
  await turned(false).catch(() => problems.push('docs/trip: the suitcase does not come home'));
  await page.close();
}

/** The rooms of the house on the first page of the docs and the list beside it light and open the same. */
async function rooms() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.goto(`${origin}/docs`);
  await page.waitForSelector('[data-arrived]', { state: 'attached' });
  await page.waitForTimeout(1800);
  await page.locator('.rooms a').nth(2).hover();
  const sign = await page.locator('.house-model[data-near="2"] > b').textContent();
  if (sign !== 'With AI') problems.push('docs: the list does not light its room');
  if (await page.locator('.house-model[data-live]').count())
    problems.push('docs: a look at the list draws the whole house');
  const { x, y, width, height } = await page.locator('.house-model').boundingBox();
  await page.mouse.move(x + width * 0.22, y + height * 0.7);
  await page
    .waitForSelector('.rooms a:nth-child(2)[data-near]', { timeout: 5000 })
    .catch(() => problems.push('docs: a room does not light its row'));
  await page.mouse.click(x + width * 0.22, y + height * 0.7);
  await page
    .waitForURL(/docs\/trip$/)
    .catch(() => problems.push('docs: a press on a room does not open it'));
  await page.close();
  for (const locale of ['en-US', 'zh-CN']) {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, locale });
    await phone.goto(`${origin}/docs`);
    const end = await phone.locator('.rooms a').last().boundingBox();
    if (end.y + end.height > 780)
      problems.push(`docs: on a phone the navigation covers the last group (${locale})`);
    await phone.close();
  }
}

/** On a phone every word of every page is on the screen, and nothing has to be pushed aside to be read. */
async function phones(locale) {
  const context = await browser.newContext({
    locale,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  for (const file of globSync('**/*.html', { cwd: root }).toSorted()) {
    const path = `/${file.replaceAll('\\', '/').replace(/(index)?\.html$/, '')}`;
    await page.goto(origin + path);
    await page.waitForSelector('[data-arrived]', { state: 'attached' });
    // The home page is covered until its first picture is drawn, which takes a slow computer a while.
    await page.waitForFunction(
      () => !document.querySelector('.wait')?.checkVisibility({ visibilityProperty: true }),
    );
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await page.evaluate(async () => {
        // Fonts and responsive images can move the end after a resize. A word that can
        // still scroll past the toolbar is not a test of the last visible line.
        await document.fonts.ready;
        for (let attempt = 0; attempt < 5; attempt++) {
          scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
          for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
          if (document.documentElement.scrollHeight - scrollY - innerHeight <= 1) return;
        }
        throw Error('Could not reach the end of ' + location.pathname + ' at ' + innerWidth);
      });
      if (path === '/apps') {
        const hiddenWindows = await page
          .locator('.lit-wall .t-arches > *:has(img[data-view])')
          .evaluateAll((windows) => windows.filter((item) => !item.getClientRects().length).length);
        if (hiddenWindows) problems.push(`${width} wide: ${hiddenWindows} app windows are hidden.`);
      }
      const found = await page.evaluate(findProblems, { end: true });
      const hidden = await page.evaluate(() =>
        [...document.querySelectorAll('pre')]
          .filter((one) => one.scrollWidth > one.clientWidth + 1)
          .map((one) => ({ rule: 'A command that ends out of sight', text: one.innerText })),
      );
      for (const { rule, text, detail = '' } of [...found, ...hidden])
        // The website scrolls like any other, and only the apps hold still at their edges.
        if (!rule.startsWith('Bounces'))
          problems.push(`${path}, ${locale}, ${width} wide: ${rule}: ${text} ${detail}`);
    }
  }
  await context.close();
}

// The website can be a deployment ahead of the demo. Both links must wait for the app.
async function demoLinks() {
  const page = await browser.newPage();
  const html = readFileSync(join(root, 'apps.html'), 'utf8');
  // The wall has room for fewer apps than the table. Exercise two windows that actually exist.
  const ids = [...html.matchAll(/src="\.\/views\/([a-z0-9-]+)\.svg"/g)]
    .map((match) => match[1])
    .filter((id) => id !== 'home')
    .slice(0, 2);
  if (ids.length !== 2) throw Error('The apps page needs two demo windows for this check.');
  for (const apps of [[], ['home', ids[0]], ['home', ...ids], ['home']]) {
    const data = apps.length
      ? `<script type="application/json" id="demo">${JSON.stringify({ version: 'test', apps })}</script>`
      : '';
    await page.route(
      origin + '/apps',
      (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: html.replace('</head>', () => data + '</head>'),
        }),
      { times: 1 },
    );
    await page.goto(origin + '/apps');
    await page.waitForSelector('[data-arrived]', { state: 'attached' });
    if (await page.locator('.lit-wall a:not([href])').count())
      problems.push('An unavailable app still has a link.');
    for (const id of ids) {
      const links = await page.locator(`a[href="https://demo.tupa.one/${id}/"]`).count();
      if (links !== (apps.includes(id) ? 2 : 0))
        problems.push(`Wrong demo links for ${id} when the demo has ${apps.join(', ')}`);
    }
  }
  await page.close();
}

try {
  await demoLinks();
  await Promise.all([phones('en-US'), phones('zh-CN')]);
  await story();
  await what();
  await bare();
  await lead(false);
  await lead(true);
  await turns();
  await rooms();
  for (const [from, press] of WAYS) await go({ from, press, colorScheme: 'light' });
  await stay('light');
  await stay('dark');
  // Only the pages without pictures follow the person, so these two stand for dark mode.
  await go({ from: '/docs', press: 'install', colorScheme: 'dark' });
  await go({ from: '/privacy', press: 'docs', colorScheme: 'dark' });
  await go({ from: '/docs', press: 'home', colorScheme: 'light', slow: true });
} finally {
  await browser.close();
  server.close();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(
  'Every page of the website fits a phone and comes in its own colors, and its navigation can be read.',
);
