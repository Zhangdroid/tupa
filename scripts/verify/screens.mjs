// Opens every screen of the built web apps, at the sizes people have, and says what a person would
// see at once: words that are cut off, do not fit, lie on each other or cannot be read.
//
//   pnpm check:screens            all apps
//   pnpm check:screens trip       one of them
//   pnpm check:screens home       the pages of the server itself, with more apps than there are yet
//   pnpm check:screens trip --pictures /tmp/trip
//   pnpm check:screens trip --language de --language ja    only these, in every size and color
//   pnpm check:screens trip --pictures /tmp/trip --photo bridge.webp   only pictures, with this photo
//   pnpm check:screens sample     the template of a new app, once it is built
//
// It follows the links from the first screen of the public demo (`node scripts/build-web.mjs
// --demo`), so the examples decide what it sees. Give them long names, missing facts and
// an entry without a photo. docs/build/new-app.md says what still needs eyes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { harmless } from './abilities.mjs';
import { findBrowser } from './browser.mjs';
import { serveApps } from './serve.mjs';
import { findProblems, readableText } from './screen-rules.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    pictures: { type: 'string' },
    root: { type: 'string', default: 'dist/demo' },
    language: { type: 'string', multiple: true },
    photo: { type: 'string' },
  },
});

const sizes = [
  { name: 'small phone', width: 360, height: 640 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1100 },
  { name: 'low laptop', width: 1280, height: 640 },
  { name: 'MacBook Air', width: 1440, height: 789 },
  { name: 'very large screen', width: 2560, height: 1300 },
];
// Reading every color takes a picture, so a phone and a laptop stand for the others.
// The other languages show whether their words fit where there is little room for them.
const narrow = new Set(['small phone', 'phone']);
const colorSizes = new Set(['phone', 'MacBook Air']);

const root = resolve(values.root);
const installed = JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8')).map(({ path }) => path);
const folders = new Map(installed.map((path) => [path, join(root, path)]));
// The template is no app, so it is never among those of the demo.
folders.set('sample', resolve('scripts/new-app/template/dist/client'));
folders.set('home', root);
const apps = positionals.length ? positionals : ['home', ...installed];
for (const app of apps)
  if (!existsSync(folders.get(app) ?? '')) throw Error(`${app} is not built.`);

const { origin, close } = await serveApps(root, folders);

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
// Each round has a browser of its own. All pages of one browser are drawn by one process, so a page
// whose surfaces take long to draw would hold up the others, for half a minute on a busy computer.
const launch = () =>
  chromium.launch({
    executablePath,
    // The surfaces are drawn with WebGL, also where there is no graphics card.
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

/** So many pages of one kind are looked at, such as trips. */
const most = 8;

/** What was found, with every place it was seen. */
const found = new Map();
const report = (where, size, problems) => {
  for (const { rule, text, detail } of problems) {
    const key = `${rule}: ${text}`;
    const entry = found.get(key) ?? { rule, text, detail, places: new Set() };
    entry.places.add(`${where}, ${size}`);
    found.set(key, entry);
  }
};

/** A photo so pale that words on it need their shade. */
const pale = {
  contentType: 'image/svg+xml',
  body: Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200" fill="#f4f6f8"/></svg>',
  ),
};
const photo = values.photo ? { contentType: 'image/webp', body: readFileSync(values.photo) } : pale;
/** What each picture shows, for whoever puts them on a page. */
const pictures = [];
const seen = new Set();
/** What the home page may hold one day: names and sentences of every length, and one without any. */
const manyApps = [
  ['Trip', 'Plan each day, keep ideas and split what you spend.'],
  ['Books', 'What you read.'],
  [
    'Papers of the whole family',
    'Contracts, letters, warranties and receipts in one place, with a word before one of them runs out.',
  ],
  ['Running'],
  ['Money', 'Where it goes, month by month.'],
].map(([name, about]) => ({ path: 'trip', name, about: about && { en: about } }));

async function look({ app, locale, photos, colors, onlyNarrow }) {
  const browser = await launch();
  const context = await browser.newContext({ locale, viewport: sizes[1], reducedMotion: 'reduce' });
  // Nothing depends on the network: each photo is pale, or missing as it is without a connection.
  await context.route(
    (url) => url.origin !== origin && url.protocol.startsWith('http'),
    (route) =>
      photos && route.request().resourceType() !== 'fetch'
        ? route.fulfill({
            ...photo,
            headers: { 'Access-Control-Allow-Origin': '*' },
          })
        : route.abort(),
  );
  // A picture for others shows only the apps that there are.
  if (app === 'home' && !values.photo)
    await context.route('**/apps.json', (route) => route.fulfill({ json: manyApps }));
  const page = await context.newPage();
  page.on('pageerror', ({ message }) => {
    // Chrome gives up a transition after four seconds, which drawing without a graphics card can take.
    // The page still changes, and whether it does is checked below.
    if (!harmless(message))
      report(`${app} ${locale}`, 'any size', [{ rule: 'The page failed', text: message }]);
  });
  await page.addInitScript((colors) => {
    // Words take the same place without the drawn surfaces, and much less time.
    // oxlint-disable-next-line typescript/unbound-method
    const context = HTMLCanvasElement.prototype.getContext;
    if (!colors)
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind.startsWith('webgl') ? null : context.call(this, kind, ...args);
      };
    // Counts the page changes that a person sees as one.
    window.pageChanges = 0;
    const start = document.startViewTransition?.bind(document);
    if (start)
      document.startViewTransition = (...args) => {
        window.pageChanges++;
        return start(...args);
      };
  }, colors);
  /** Waits until nothing moves or changes its size any more. */
  const settle = () =>
    page.evaluate(async () => {
      // A busy computer draws a frame now and then. Between two of them everything stands still, also a
      // button on its way to its place, so time alone says nothing: frames have to pass as well.
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const isMoving = () =>
        document
          .getAnimations()
          .some(
            ({ playState, effect, timeline }) =>
              playState === 'running' &&
              timeline === document.timeline &&
              Number.isFinite(effect.getComputedTiming().endTime),
          );
      const until = performance.now() + 15000;
      let last = '';
      for (let same = 0; same < 2 && performance.now() < until;) {
        await new Promise((done) => setTimeout(done, 80));
        for (let i = 0; i < 3; i++) await frame();
        const now = [...document.querySelectorAll('body *')]
          .map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return [x, y, width, height].map(Math.round).join();
          })
          .join(';');
        same = now === last && !isMoving() ? same + 1 : 0;
        last = now;
      }
    });
  const variant = `${locale}${photos ? '' : ', without photos'}`;

  const checkWords = async (where) => {
    for (const size of sizes) {
      if (onlyNarrow && !narrow.has(size.name)) continue;
      await page.setViewportSize(size);
      await settle();
      const problems = await lasting(() => page.evaluate(findProblems));
      const atEnd = async () => {
        // A page can still grow after that, on a slow computer more than once. Then its end is lower.
        for (let turn = 0, there = false; turn < 5 && !there; turn++) {
          await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
          await settle();
          there = await page.evaluate(
            () => scrollY + innerHeight >= document.documentElement.scrollHeight - 1,
          );
        }
        return await page.evaluate(findProblems, { end: true });
      };
      problems.push(...(await lasting(atEnd)));
      await page.evaluate(() => scrollTo(0, 0));
      report(where, size.name, problems);
    }
  };
  const checkColors = async (where) => {
    // The first grains of a picture take a few seconds without a graphics card. Until then its place is one
    // color, which makes a very small file.
    const slot = page.locator('[data-scene]').first();
    for (let i = 0; values.pictures && i < 15 && (await slot.count()); i++) {
      if ((await slot.screenshot({ timeout: 5000 }).catch(() => '')).length > 20_000) break;
      await page.waitForTimeout(1000);
    }
    for (const size of sizes.filter(({ name }) => colorSizes.has(name))) {
      await page.setViewportSize(size);
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await settle();
        await page.waitForTimeout(400);
        if (values.pictures) {
          const file = `${where} ${size.name} ${colorScheme}.png`.replaceAll(/[/?&=:]/g, '-');
          mkdirSync(values.pictures, { recursive: true });
          await page.screenshot({ path: join(values.pictures, file) });
          pictures.push({ file, screen: where, size: size.name, scheme: colorScheme });
        }
        // Measuring takes most of the time, and only counts with a pale photo.
        if (values.photo) continue;
        report(where, `${size.name}, ${colorScheme}`, await lasting(() => readColors(page)));
      }
    }
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  };
  const check = async (name) => {
    seen.add(name);
    await (colors ? checkColors : checkWords)(`${name} (${variant})`);
    await page.setViewportSize(sizes[1]);
  };

  const start = app === 'home' ? '/' : `/${app}/`;
  const kindOf = ({ pathname, searchParams }) =>
    // The pages of the server itself have nothing in common.
    app === 'home'
      ? pathname
      : pathname
          .slice(start.length)
          .split('/')
          .filter(Boolean)
          // One of many has an id, and a page of its own has a name.
          .map((part) => (part.length > 30 ? '$' : part))
          .join('/') + (searchParams.get('view') ?? '');
  // Two trips have the same screens but not the same facts, so the words of each have to fit. Their
  // colors are the same.
  const [known, waiting, visited, moved] = [new Set([start]), [start], new Set(), new Set()];
  const perKind = new Map();
  while (waiting.length) {
    const address = waiting.shift();
    const open = async () => {
      await page.goto(origin + address);
      await page.waitForSelector('[data-page], main, h1', { state: 'attached' });
      // The first page of a visitor starts the server of the demo, which fills itself.
      await page.locator('.ta-demo:enabled').waitFor({ state: 'attached', timeout: 60_000 });
      await page.waitForTimeout(300);
      await settle();
    };
    await open();
    const kind = kindOf(new URL(origin + address));
    // The records may arrive a moment after the frame, and the title with them.
    const title = await page
      .waitForFunction(() => document.querySelector('h1')?.innerText, null, {
        polling: 100,
        timeout: 5000,
      })
      .then((found) => found.jsonValue())
      .catch(() => '');
    const name =
      `${app}: ${title.replaceAll('\n', ' ')} ${new URL(origin + address).search}`.trim();
    if (!colors || !visited.has(kind)) await check(name);
    visited.add(kind);

    const links = await page.$$eval('a[href]', (links) => links.map(({ href }) => href));
    for (const href of links) {
      const next = new URL(href);
      // Links of the home page also lead into the other apps, which have their own turn.
      if (app === 'home' && installed.includes(next.pathname.split('/')[1])) continue;
      if (next.origin !== origin || !next.pathname.startsWith(start)) continue;
      const way = `${kind} to ${kindOf(next)}`;
      if (!colors && !onlyNarrow && !moved.has(way) && kind !== kindOf(next)) {
        moved.add(way);
        const before = await page.evaluate(() => document.body.innerText);
        const clicked = await page.evaluate((href) => {
          // The logo loads another document, and the browser fades between those itself.
          const link = [
            ...document.querySelectorAll('a[href]:not(.ta-brand > [aria-label^=Tupa])'),
          ].find((link) => link.href === href);
          link?.click();
          return !!link;
        }, href);
        if (clicked)
          await page
            .waitForFunction(
              ([href, before]) => location.href === href && document.body.innerText !== before,
              [href, before],
              { polling: 100, timeout: 60_000 },
            )
            .catch(() =>
              report(name, 'any size', [
                { rule: 'Does not lead to its page', text: next.search || next.pathname },
              ]),
            );
        await settle();
        if (clicked && !(await page.evaluate(() => window.pageChanges)))
          report(name, 'any size', [
            { rule: 'Changes without a transition', text: next.search || next.pathname },
          ]);
        await open();
      }
      // Another day of one timeline is the same screen.
      const key = next.pathname + (next.search && `?view=${next.searchParams.get('view') ?? ''}`);
      if (known.has(key)) continue;
      known.add(key);
      // An app can hold hundreds of one kind. Some of them say enough.
      const of = kindOf(next);
      perKind.set(of, (perKind.get(of) ?? 0) + 1);
      if (perKind.get(of) > most) continue;
      waiting.push(next.pathname + next.search);
    }
    if (address !== start) continue;

    // The same screen before someone has added anything.
    const change = (situation) =>
      page.evaluate(
        (situation) =>
          fetch('/v1/demo', {
            method: 'POST',
            body: JSON.stringify({ do: 'change', situation }),
          }).then(({ ok }) => ok),
        situation,
      );
    if (!(await change('empty'))) throw Error('The demo can’t be emptied.');
    // The device still shows what it had until it has asked the server.
    const waitFor = (filled) =>
      page
        .waitForFunction(
          ([start, filled]) =>
            [...document.querySelectorAll('main a[href]')].some(
              ({ pathname }) => pathname.startsWith(start) && pathname !== start,
            ) === filled,
          [start, filled],
          { polling: 100, timeout: 15_000 },
        )
        .catch(() => {});
    /**
     * Presses the plus, and says what opened: a sheet, or the things to choose from. The one of an app
     * for files opens the window of the computer, which has nothing to look at.
     */
    const pressPlus = async () => {
      const chooser = page.waitForEvent('filechooser', { timeout: 60_000 }).then(
        () => computer,
        () => {},
      );
      await page.locator('.t-add-toggle').click();
      const own = page
        .locator('dialog[open], .t-add button:not(.t-add-toggle):visible')
        .first()
        .waitFor({ timeout: 60_000 });
      own.catch(() => {});
      if ((await Promise.race([chooser, own])) === computer) return computer;
      return page.evaluate(() => document.querySelector('dialog[open] :is(h1, h2)')?.innerText);
    };
    await open();
    if (app !== 'home') await waitFor(false);
    await settle();
    await check(`${app}: with nothing in it`);
    if (app !== 'home' && ![undefined, computer].includes(await pressPlus())) {
      await settle();
      await check(`${app}: the first form of the plus`);
    }
    await change('everyday');
    await open();
    if (app === 'home') continue;
    await waitFor(true);
    await settle();

    // What opens over the first screen: the settings, and each thing that can be added.
    await page.locator('.t-avatar-button').first().click();
    await settle();
    await check(`${app}: settings`);
    await page.goto(origin + address);
    const early = await pressPlus();
    for (let item = 0; ; item++) {
      await open();
      const late = await pressPlus();
      // A quick person must not get another form than one who waits.
      if (early !== late)
        report(`${app} ${locale}`, 'any size', [
          { rule: 'The plus opens something else at first', text: `${early}, then ${late}` },
        ]);
      if (late === computer) break;
      await settle();
      if (await page.locator('dialog[open]').count()) {
        await check(`${app}: the form of the plus`);
        break;
      }
      const items = page.locator('.t-add button:not(.t-add-toggle):visible');
      if (item >= (await items.count())) break;
      const label = await items.nth(item).innerText();
      await items.nth(item).click();
      await settle();
      await check(`${app}: ${label}`);
    }
  }
  await browser.close();
}

/** What `pressPlus` says of a window of the computer to choose files. */
const computer = 'the files of this computer';

/** A slow computer is still moving things into place. Only what is there twice is a problem. */
async function lasting(find) {
  const first = await find();
  if (!first.length) return first;
  await new Promise((done) => setTimeout(done, 1200));
  const keys = new Set((await find()).map(({ rule, text }) => rule + text));
  return first.filter(({ rule, text }) => keys.has(rule + text));
}

/** Measures every word against what is really behind it. */
async function readColors(page) {
  const still = await page.addStyleTag({
    content: '*,*::before,*::after{transition:none!important}',
  });
  const texts = await page.evaluate(readableText);
  const style = await page.addStyleTag({
    content:
      '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}',
  });
  await page.waitForTimeout(80);
  const behind = (await page.screenshot()).toString('base64');
  for (const added of [style, still]) await added.evaluate((element) => element.remove());
  return await page.evaluate(
    async ([texts, behind]) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + behind;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const linear = (value) =>
        value <= 0.04045 * 255 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;
      const light = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      const problems = [];
      for (const { text, color, alpha, box } of texts) {
        const [x, y] = [Math.max(0, box.x), Math.max(0, box.y)];
        const width = Math.min(image.width - x, box.width);
        const height = Math.min(image.height - y, box.height);
        if (width < 2 || height < 2) continue;
        const { data } = context.getImageData(x, y, width, height);
        const ratios = [];
        for (let i = 0; i < data.length; i += 4 * 7) {
          const back = [data[i], data[i + 1], data[i + 2]];
          const [a, b] = [
            light(color.map((part, at) => part * alpha + back[at] * (1 - alpha))),
            light(back),
          ];
          ratios.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
        }
        ratios.sort((a, b) => a - b);
        // A few grains of a picture may touch a word.
        const ratio = ratios[Math.floor(ratios.length * 0.2)];
        // Pictures round their colors.
        if (ratio < 4.35)
          problems.push({
            rule: 'Hard to read',
            text,
            detail: `${ratio.toFixed(1)}:1 instead of 4.5:1`,
          });
      }
      return problems;
    },
    [texts, behind],
  );
}

const began = performance.now();
// These two are looked at in every size and color. The second one is the one that nobody looks at by hand.
const everywhere = values.language ?? ['en-US', 'zh-CN'];
const others = values.language ? [] : ['de', 'fr', 'es', 'ja', 'ko', 'zh-TW'];
const rounds = apps.flatMap((app) =>
  (values.photo ? [true] : [true, false]).flatMap((colors) => [
    ...everywhere.map((locale, index) => ({
      app,
      locale,
      photos: index === 0,
      colors,
    })),
    ...(colors ? [] : others.map((locale) => ({ app, locale, onlyNarrow: true }))),
  ]),
);
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (rounds.length) {
      await look(rounds.shift());
    }
  }),
);
close();

if (values.pictures)
  writeFileSync(join(values.pictures, 'pictures.json'), JSON.stringify(pictures));
const seconds = Math.round((performance.now() - began) / 1000);
console.log(`Looked at ${seen.size} screens in ${sizes.length} sizes, ${seconds} s.`);
for (const { rule, text, detail, places } of found.values()) {
  const [first, ...rest] = places;
  console.log(`\n${rule}: “${text}”${detail ? `. ${detail}` : ''}`);
  console.log(`  ${first}${rest.length ? ` and ${rest.length} more` : ''}`);
}
if (found.size) {
  console.log(
    `\n${found.size} things to fix. The rules are in packages/shared/design/language.md.`,
  );
  process.exitCode = 1;
}
