// Presses every button of the built web apps once and says which ones do nothing or fail,
// and where a part of the page jumps to its new place instead of gliding.
//
//   pnpm check:buttons            all apps
//   pnpm check:buttons trip       one of them
//
// It starts at every kind of page of the public demo (`node scripts/build-web.mjs --demo`) and goes
// three presses deep, such as the plus, a kind and a button of its form. It cannot know what a button should do. That is what a flow is for.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { harmless, notice, setClock, standIns, withoutDrawing } from './abilities.mjs';
import { findBrowser } from './browser.mjs';
import { watchMotion } from './motion-rules.mjs';
import { serveApps } from './serve.mjs';

const root = resolve('dist/demo');
const template = resolve('scripts/new-app/template/dist/client');
const apps = process.argv.slice(2);
if (!apps.length) {
  apps.push(...JSON.parse(readFileSync(join(root, 'apps.json'), 'utf8')).map(({ path }) => path));
  if (existsSync(template)) apps.push('sample');
}
const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
const { origin, close } = await serveApps(root, new Map([['sample', template]]));
const browser = await chromium.launch({ executablePath });

const openMenu = '.t-add-toggle[aria-expanded=true]';
const found = [];
/** Buttons that did nothing or made something jump the first time. */
const doubts = [];
const pressed = new Set();
/** Each entry is a page and the buttons that lead to what is tried next. */
const waiting = apps.map((app) => ({ app, address: `/${app}/`, way: [] }));
const seen = new Set(waiting.map(({ address }) => address));

/**
 * Every page begins at this moment. Otherwise a plan of the example could begin between two of them,
 * and a button that the first one had would be gone in the next.
 */
const began = Date.now();

/** Runs in the page. Hidden ones do not count, because a page may build more of them at any time. */
function setUp() {
  const all = 'button, [role=button], summary, input[type=file]';
  const nameOf = (node) =>
    (node.getAttribute('aria-label') ?? node.innerText ?? '').replace(/\s+/g, ' ').trim();
  const visible = () =>
    [...document.querySelectorAll(all)].filter((node) =>
      node.checkVisibility({ visibilityProperty: true }),
    );
  let touched;
  window.tupaButtons = {
    /** Those that can be pressed now, each with its place in the page. A choice already made stays. */
    list() {
      const sheet = [...document.querySelectorAll('dialog:modal')].at(-1);
      return visible()
        .map((node, at) => ({ node, at }))
        .filter(
          ({ node }) =>
            (!sheet || sheet.contains(node)) &&
            !node.disabled &&
            // A touch does nothing on purpose where a button has to be held.
            !node.matches('.t-hold') &&
            !node.closest('[inert], [aria-hidden=true]') &&
            !['aria-checked', 'aria-selected', 'aria-current', 'aria-pressed'].some((name) =>
              ['true', 'page', 'date'].includes(node.getAttribute(name)),
            ),
        )
        .map(({ node, at }) => ({
          at,
          name: nameOf(node),
          // A name that turns around, such as from “Everything” to “Nothing”, leaves open whether it
          // says what is chosen or what a press would do.
          pressed: node.getAttribute('aria-pressed'),
          // Ten days or trips in a row are one kind of button.
          kind: `${node.className} ${node.closest('[class]:not(button)')?.className}`,
        }));
    },
    /** The other names that a switch has now, after it was pressed. */
    renamed({ name, pressed }) {
      // A list may stand in another order than when its buttons were counted, so this looks at the
      // place that was pressed.
      const node = touched?.node.isConnected ? touched.node : visible()[touched?.at];
      const now = node?.getAttribute('aria-pressed');
      return pressed !== null && now && now !== pressed && nameOf(node) !== name && nameOf(node);
    },
    working() {
      return touched?.node.isConnected && touched.node.getAttribute('aria-busy') === 'true';
    },
    /** What stands around the button, for a finding that no one can repeat. */
    around() {
      return touched?.node
        .closest('section, form, dialog')
        ?.innerText.replace(/\s+/g, ' ')
        .slice(0, 200);
    },
    confirmed() {
      return touched?.confirmed === true;
    },
    press({ at, name }) {
      const now = visible();
      // The time in a name may have moved on.
      const node =
        now[at] && nameOf(now[at]) === name
          ? now[at]
          : (now.find((node) => nameOf(node) === name) ?? now[at]);
      touched = node && { node, at: now.indexOf(node) };
      // A busy runner can miss the whole confirmation between accessibility snapshots.
      // Observe the visible replacement label in the page. A spinner alone is no success.
      if (node?.querySelector(':scope > .t-label')) {
        const press = touched;
        const observer = new MutationObserver(() => {
          const label = node.querySelector(':scope > .t-label');
          if (
            !label ||
            !label.querySelector('.t-draw') ||
            node.getAttribute('aria-busy') === 'true'
          )
            return;
          requestAnimationFrame(() => {
            if (
              label.checkVisibility({ visibilityProperty: true }) &&
              nameOf(label) &&
              nameOf(label) !== name
            )
              press.confirmed = true;
          });
        });
        observer.observe(node, { childList: true, subtree: true });
        setTimeout(() => observer.disconnect(), 20_000);
      }
      node?.click();
    },
  };
}
const buttons = (page) => page.evaluate(() => window.tupaButtons.list());
const press = (page, button) => page.evaluate((button) => window.tupaButtons.press(button), button);

/**
 * The examples as the first visitor got them, because the address of one is another one each time
 * they are made. The browser keeps them with the storage of the pages.
 */
const examples = new Map();
async function open({ app, address, way }) {
  const context = await browser.newContext({
    storageState: examples.get(app),
    locale: 'en-US',
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
    hasTouch: true,
    isMobile: true,
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await context.route(
    (url) => url.origin !== origin && url.protocol.startsWith('http'),
    (route) => route.abort(),
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', ({ message }) => {
    if (!harmless(message)) errors.push(message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
      errors.push(message.text());
  });
  // Keeps the file dialog closed.
  page.on('filechooser', () => {});
  await page.addInitScript(setClock, began);
  await page.addInitScript(standIns);
  await page.addInitScript(withoutDrawing);
  await page.addInitScript(setUp);
  await page.addInitScript(watchMotion);
  await page.goto(origin + address);
  await page.locator('h1').first().waitFor();
  // The first visitor of the demo waits for its server.
  await page.locator('.ta-demo:enabled').waitFor({ state: 'attached', timeout: 60_000 });
  await settled(page);
  if (!examples.has(app)) examples.set(app, await context.storageState({ indexedDB: true }));
  for (const step of way) {
    await press(page, step);
    await page.locator(step.opens).first().waitFor();
    await settled(page);
  }
  return { page, errors, context };
}
/** A page that still fills would get other buttons a moment later. */
async function settled(page) {
  const end = Date.now() + 5000;
  // A page says so while it waits for its records.
  await page
    .waitForFunction(() => !document.querySelector('[aria-busy=true]:not(button, .ts-answer)'))
    .catch(() => {});
  // Between a menu that closes and the sheet that follows, nothing changes for a moment.
  for (let last, same = 0; same < 3 && Date.now() < end;) {
    const now = await notice(page);
    same = now === last ? same + 1 : 0;
    last = now;
    await page.waitForTimeout(60);
  }
}

const pageKind = (address) => {
  const { pathname, searchParams } = new URL(address, origin);
  return `${pathname.split('/').length} ${pathname.split('/')[1]} ${searchParams.get('view') ?? ''}`;
};

const sheets = new Set();
/** Presses one button. A page that looks the same again afterwards serves for the next one too. */
async function tryButton(place, button, at) {
  at.now ??= await open(place);
  const { page, errors, context } = at.now;
  const before = await notice(page);
  await page.evaluate(() => window.tupaMotion.start());
  await press(page, button);
  const end = Date.now() + 2500;
  let changed = false;
  while (!changed && Date.now() < end) {
    await page.waitForTimeout(100);
    changed = (await notice(page)) !== before;
  }
  // On a busy computer the work itself may take longer than that, and one look at the page too.
  if (!changed)
    await page
      .waitForFunction(() => !window.tupaButtons.working(), undefined, { timeout: 20_000 })
      .catch(() => {});
  await settled(page);
  if (!changed) changed = await page.evaluate(() => window.tupaButtons.confirmed());
  const around = changed || (await page.evaluate(() => window.tupaButtons.around()));
  const jumps = await page.evaluate(() => window.tupaMotion.stop()).catch(() => []);
  const renamed = await page
    .evaluate((button) => window.tupaButtons.renamed(button), button)
    .catch(() => false);
  const sheet = await page.evaluate(() => {
    const top = [...document.querySelectorAll('dialog:modal')].at(-1);
    const named = top?.getAttribute('aria-label') || top?.querySelector('h1, h2')?.innerText;
    return named || (top && [...top.querySelectorAll('button')].map((one) => one.innerText).join());
  });
  const menu = !sheet && (await page.locator(openMenu).count()) > 0;
  const said = errors.splice(0);
  if (changed && (sheet || menu)) {
    await page.keyboard.press('Escape');
    await settled(page);
  }
  if (!changed || said.length || (await notice(page)) !== before) {
    await context.close();
    at.now = undefined;
  }
  if (renamed) said.push(`it is now called “${renamed}”. Show the choice, not the next step`);
  return { changed, sheet, menu, errors: said, jumps, around };
}

async function visit(place) {
  const { app, address, way, name: from = '' } = place;
  const first = await open(place);
  const all = await buttons(first.page);
  // Otherwise a page that never got its records would pass without a single button of its own.
  // Links count as well: this browser draws no map, so the signs on one are missing.
  const links = await first.page.locator('a:visible').count();
  if (!way.length && all.length + links < 4) found.push(`${address} has almost nothing to press.`);
  if (!way.length)
    for (const href of await first.page.$$eval('a[href]', (all) => all.map(({ href }) => href))) {
      const next = new URL(href);
      const key = pageKind(href);
      if (next.origin !== origin || next.pathname.split('/')[1] !== app || seen.has(key)) continue;
      seen.add(key);
      waiting.push({ app, address: next.pathname + next.search, way: [] });
    }
  const at = { now: first };
  for (const button of all) {
    const { name, kind } = button;
    // The same sheet opens from several pages.
    const family = `${app}|${place.menu ? 'menu' : (place.sheet ?? pageKind(address))}|${kind}`;
    const key = `${family}|${name.replace(/\d+/g, '0')}`;
    const relatives = [...pressed].filter((other) => other.startsWith(`${family}|`)).length;
    if (pressed.has(key) || relatives >= (place.menu ? 9 : 3)) continue;
    pressed.add(key);
    const where = `${address}${from && `, ${from}`}: “${name || 'without a name'}”`;
    const { changed, sheet, menu, errors, jumps } = await tryButton(place, button, at);
    if (!changed || jumps.length) doubts.push({ place, button, where });
    for (const error of new Set(errors)) found.push(`${where} fails: ${error}`);
    if (menu && way.length < 3 && !sheets.has(`${pageKind(address)} ${name}`)) {
      sheets.add(`${pageKind(address)} ${name}`);
      waiting.push({ app, address, way: [...way, { ...button, opens: openMenu }], name, menu });
    }
    if (sheet && way.length < 3 && !sheets.has(`${app} ${sheet}`)) {
      sheets.add(`${app} ${sheet}`);
      waiting.push({
        app,
        address,
        way: [...way, { ...button, opens: 'dialog:modal' }],
        name,
        sheet,
      });
    }
  }
  await at.now?.context.close();
}

let busy = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (waiting.length || busy) {
      const place = waiting.shift();
      if (!place) {
        await new Promise((done) => setTimeout(done, 200));
        continue;
      }
      busy++;
      await visit(place).catch((error) => found.push(`${place.address}: ${error.message}`));
      busy--;
    }
  }),
);
// A busy computer may only have been late, so they get a second chance one by one.
for (const { place, button, where } of doubts) {
  const at = {};
  const { changed, jumps, around } = await tryButton(place, button, at);
  await at.now?.context.close();
  if (!changed) found.push(`${where} does nothing. It says: ${around}`);
  for (const jump of jumps) found.push(`${where}: ${jump}`);
}
await browser.close();
close();
for (const problem of found) console.log(`✗ ${problem}`);
console.log(`${pressed.size} buttons pressed, ${found.length} problems.`);
process.exitCode = found.length ? 1 : 0;
