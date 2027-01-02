// Opens every page of every app in the public demo and says which ones the demo can't show.
//
//   pnpm check:demo            all apps, after `node scripts/build-web.mjs --demo`
//   pnpm check:demo trip       one of them
//   pnpm check:demo --in-app   in a browser without service workers, as inside the app of X on an iPhone
//
// The list of pages comes from the routes of the apps, so a new page that no example leads to fails
// here. docs/operate/demo.md says how to give it one.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { siteAddress, unpack } from '../../services/demo/src/prepared.ts';
import { harmless, setClock, withoutDrawing } from './abilities.mjs';
import { findBrowser } from './browser.mjs';
import { serveApps } from './serve.mjs';

const isInApp = process.argv.includes('--in-app');
const only = process.argv.slice(2).filter((word) => word !== '--in-app');
const template = 'scripts/new-app/template';
const apps = readdirSync('apps')
  .map((folder) => ({ folder: join('apps', folder) }))
  .filter(({ folder }) => existsSync(join(folder, 'package.json')))
  .flatMap(({ folder }) => {
    const { tupa } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    return tupa === false ? [] : [{ folder, path: tupa?.path ?? '' }];
  });
if (existsSync(join(template, 'dist/client'))) apps.push({ folder: template, path: 'sample' });

/** Every page an app has, such as `/trip/$tripId`, from the file that the build of its routes writes. */
const pagesOf = ({ folder, path }) => {
  const [, list] =
    /fullPaths:([^;]+?)fileRoutesByTo/.exec(
      readFileSync(join(folder, 'web/routeTree.gen.ts'), 'utf8'),
    ) ?? [];
  const pages = [...(list ?? '').matchAll(/'([^']+)'/g)].map(([, page]) => page);
  if (!pages.length) throw Error(`${folder} has no list of its pages.`);
  return pages.map((page) => (path ? `/${path}${page}` : page));
};
const plain = (path) => path.replace(/(.)\/$/, '$1');
const matches = (page, path) =>
  new RegExp(`^${plain(page).replace(/\/\$[^/]+/g, '/[^/]+')}$`).test(plain(path));

// A partial build still serves one shared library. Check every referenced file, even when
// the browser happens to visit only pages that do not display it.
const assets = 'dist/demo/demo/assets';
const checked = new Map();
for (const file of readdirSync(assets).filter((f) => /^full-.*\.library$/.test(f))) {
  const { about } = await unpack(new Blob([readFileSync(join(assets, file))]).stream());
  for (const [hash, name] of Object.entries(about.files)) {
    const path = join('dist/demo', siteAddress(name));
    if (!checked.has(path))
      checked.set(path, createHash('sha256').update(readFileSync(path)).digest('hex'));
    if (checked.get(path) !== hash) throw Error(`${file} needs a different copy of ${path}.`);
  }
}

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
const site = await serveApps('dist/demo', new Map([['sample', resolve(template, 'dist/client')]]));
const browser = await chromium.launch({ executablePath });
const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
// Everything a visitor reads has to come from the demo itself. Only photos may lie elsewhere.
const outside = new Set();
await context.route(
  (url) => url.origin !== site.origin && url.protocol.startsWith('http'),
  (route) => {
    if (route.request().resourceType() !== 'image')
      outside.add(new URL(route.request().url()).host);
    return route.abort();
  },
);
await context.addInitScript(withoutDrawing);
if (isInApp) await context.addInitScript(() => delete Navigator.prototype.serviceWorker);

const problems = new Set();
// A link to the demo needs its card where people post it.
for (const { path } of apps.filter(({ path }) => path !== 'sample')) {
  // A runner checks only its assigned apps, even when the whole demo is available.
  if (only.length && !only.includes(path || 'home')) continue;
  const html = readFileSync(join('dist/demo', path, 'index.html'), 'utf8');
  const [, picture] = /<meta property="og:image" content="([^"]+)"/.exec(html) ?? [];
  if (!picture || !existsSync(join('dist/demo', new URL(picture).pathname)))
    problems.add(`/${path} has no picture for a link to it.`);
}
const reached = new Set();
/** What the server says on purpose in the situation that is shown. */
let expected = () => false;
const page = await context.newPage();
// Settled screenshots miss the brief flash between the welcome and the app.
// Sample the actual painted size as well as the grid's layout size on entry.
await page.addInitScript(() => {
  if (location.protocol === 'about:') return;
  const issues = new Set();
  window.arrivalIssues = issues;
  const until = performance.now() + 10_000;
  const heights = new Map();
  let quietFrames = 0;
  const sample = () => {
    const note = document.querySelector('.ta-demo-welcome');
    const status = note?.querySelector('[role="status"]');
    const hasPage = document.querySelector('.t-main')?.textContent.trim();
    if (status && hasPage && Number(getComputedStyle(status).opacity) > 0.01) {
      const cover = getComputedStyle(note);
      if (Number(cover.opacity) < 1 || !cover.backgroundColor.startsWith('rgb('))
        issues.add('The loading message and the app can be seen together.');
    }
    const cards = [...document.querySelectorAll('.th-apps > a')];
    for (const card of cards) {
      if (!heights.has(card.pathname)) heights.set(card.pathname, card.offsetHeight);
      const first = heights.get(card.pathname);
      const now = card.getBoundingClientRect().height;
      if (Math.abs(now - first) > 1)
        issues.add(
          `The ${card.pathname} card changes height on entry (${first}px to ${Math.round(now)}px).`,
        );
    }
    const entering =
      location.pathname === '/' &&
      (!cards.length ||
        document.fonts.status === 'loading' ||
        cards.some((card) => card.getAnimations().length) ||
        document.querySelector('.th-apps [data-waits]'));
    quietFrames = note || !hasPage || entering ? 0 : quietFrames + 1;
    if (performance.now() < until && quietFrames < 3) requestAnimationFrame(sample);
    else window.arrivalDone = true;
  };
  requestAnimationFrame(sample);
});
const here = () => new URL(page.url()).pathname;
page.on('pageerror', ({ message }) => {
  if (!harmless(message)) problems.add(`${here()} failed: ${message}`);
});
page.on('response', (response) => {
  const { pathname, origin } = new URL(response.url());
  // The first question of an app may come before its sign-in. It asks again right after.
  const early = response.status() === 401 && !pathname.startsWith('/v1/auth/');
  // Nobody has made the small copy of this photo yet. The app makes it from the photo and keeps it.
  const isNew = response.status() === 404 && /^\/v1\/assets\/\w+\/thumbnail$/.test(pathname);
  if (isNew) return;
  if (origin === site.origin && response.status() >= 400 && !early && !expected(response.status()))
    problems.add(`${here()} asked for ${pathname} and got ${response.status()}.`);
});

// Each app loads its own stylesheet. A Home-only override once made the label change on navigation.
let demoStyle;
/** Opens an address and gives the words on it, once it has stopped to fill. */
async function open(address) {
  // An address with only another part after the # would not load again.
  await page.goto('about:blank');
  await page.goto(site.origin + address);
  await page.locator('h1').first().waitFor({ timeout: 40_000 });
  let last;
  for (let same = 0, turn = 0; same < 4 && turn < 40; turn++) {
    await page.waitForTimeout(150);
    const now = await page.locator('body').innerText();
    same = now === last ? same + 1 : 0;
    last = now;
  }
  if (address === '/') await page.waitForFunction(() => window.arrivalDone);
  for (const issue of await page.evaluate(() => [...window.arrivalIssues]))
    problems.add(`${address}: ${issue}`);
  const { pathname } = new URL(address, site.origin);
  if (pathname === '/server' && (await page.locator('#ths-storage').isVisible())) {
    await checkServerAlignment();
  }
  const label = page.locator('.ta-demo');
  if (await label.isVisible()) {
    const style = await label.evaluate((button) => {
      const { backgroundColor, color, height, fontWeight } = getComputedStyle(button);
      return [
        backgroundColor,
        color,
        height,
        fontWeight,
        getComputedStyle(button, '::before').backgroundColor,
      ].join('|');
    });
    demoStyle ??= style;
    if (style !== demoStyle) problems.add(`${pathname} changes the appearance of the demo button.`);
  }
  // An address such as /trip/settings opens a sheet over the first page.
  const isSheet = (await page.locator('dialog[open]').count()) > 0;
  if (plain(here()) !== plain(pathname) && !isSheet)
    problems.add(`${pathname} leads to ${here()} instead.`);
  else reached.add(pathname);
  return last;
}
/** What the button of the demo asks for. */
const ask = (request) =>
  page.evaluate(
    async (request) =>
      (await fetch('/v1/demo', { method: 'POST', body: JSON.stringify(request) })).json(),
    request,
  );
const demoPerson = { email: 'alex@example.com', password: 'example-password' };
const { demoSituations, demoVisits } = await import('../../packages/web/account/src/demo/lists.ts');

/** Asks the server as a program that is signed in too. `zone` is its id or which answer made it. */
const signedIn = (requests) =>
  page.evaluate(
    async ([person, requests]) => {
      const send = async (path, body, headers = {}) => {
        const response = await fetch(path, {
          method: body ? 'POST' : 'GET',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json', ...headers },
          ...(body && { body: JSON.stringify(body) }),
        });
        if (!response.ok) throw Error(`${path} answered ${response.status}.`);
        return response.json();
      };
      const { accessToken } = await send('/v1/auth/login', person);
      const answers = [];
      for (const { path, body, zone } of requests)
        answers.push(
          await send(path, body, {
            Authorization: `Bearer ${accessToken}`,
            ...(zone !== undefined && { 'X-Zone-Id': answers[zone]?.id ?? zone }),
          }),
        );
      return answers;
    },
    [demoPerson, requests],
  );

const chosen = apps.filter(({ path }) => !only.length || only.includes(path || 'home'));
// The report in a problem row clears its icon. The same indent in server maintenance
// would put the supporting text and the action on an unrelated edge.
async function checkServerAlignment() {
  const original = page.viewportSize();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const aligned = await page.locator('.ths-maintenance').evaluateAll((sections) => {
      const box = (element) => element.getBoundingClientRect();
      const near = (a, b) => Math.abs(a - b) <= 1;
      const first = box(document.querySelector('.ths-head'));
      return (
        sections.length === 2 &&
        sections.every((section) => {
          const title = box(section.querySelector('h2'));
          const action = box(section.querySelector(':scope > .t-button'));
          const detail = box(section.querySelector('.ths-details p'));
          return (
            near(first.left, title.left) &&
            near(title.left, detail.left) &&
            (innerWidth < 620
              ? near(action.left, title.left) && action.top >= detail.bottom
              : near(action.right, box(section).right) &&
                near(action.top + action.height / 2, title.top + title.height / 2))
          );
        })
      );
    });
    if (!aligned) problems.add(`Server headings, details or actions are misaligned at ${width}px.`);
  }
  if (original) await page.setViewportSize(original);
}

// Test the narrowest three-column layout. A wrapped preview used to push every row down
// after the entrance. Compare the actual card boxes without the entrance transforms.
async function checkCardHeights() {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.locator('.th-apps [data-waits]').first().waitFor({ state: 'detached' });
  const catalog = JSON.parse(readFileSync('dist/demo/apps.json', 'utf8'));
  const { ready, waiting, overflow } = await page
    .locator('.th-apps')
    .evaluate(async (grid, catalog) => {
      await document.fonts.ready;
      const heights = () =>
        Array.from(grid.querySelectorAll(':scope > a'), (link) => link.offsetHeight);
      // A translated fact may fit on its own but not beside the meter.
      const fact = grid.querySelector('.th-fact:has(.th-meter) > :first-child');
      if (fact) {
        const normal = heights();
        const space = Math.floor(fact.parentElement.clientWidth * 0.9);
        fact.style.width = `${space}px`;
        const long = heights();
        const fits =
          fact.offsetWidth === space &&
          fact.parentElement.scrollWidth <= fact.parentElement.clientWidth + 1;
        fact.style.removeProperty('width');
        if (!fits || normal.some((height, i) => height !== long[i]))
          throw Error('A meter took space away from its fact.');
      }
      const ready = heights();
      const paragraphs = Array.from(grid.querySelectorAll('p'));
      const saved = paragraphs.map((p) => Array.from(p.childNodes));
      for (const p of paragraphs) p.replaceChildren();
      const waiting = heights();
      // No recent records: the app's own description replaces the same two
      // lines. One long description used to grow every row at once.
      const overflow = [];
      const names = paragraphs.map((p) => p.closest('a').pathname.split('/')[1]);
      const descriptions = names.map((path) => catalog.find((app) => app.path === path)?.about);
      const languages = new Set(descriptions.flatMap((about) => Object.keys(about ?? {})));
      for (const language of languages) {
        paragraphs.forEach((p, index) => {
          p.lang = language;
          p.textContent = descriptions[index]?.[language] ?? '';
        });
        paragraphs.forEach((p, index) => {
          if (p.offsetHeight > 2 * parseFloat(getComputedStyle(p).lineHeight) + 2)
            overflow.push(`${names[index]} (${language})`);
        });
      }
      paragraphs.forEach((p, index) => {
        p.removeAttribute('lang');
        p.replaceChildren(...saved[index]);
      });
      return { ready, waiting, overflow };
    }, catalog);
  if (overflow.length)
    problems.add(`Home descriptions need more than two lines: ${overflow.join(', ')}.`);
  if (!ready.length || ready.some((value, index) => value !== ready[0] || value !== waiting[index]))
    problems.add('Home cards change height as their previews arrive at 1024px.');
  if (original) await page.setViewportSize(original);
}

// Inverting the glass before its label made the selected words disappear for a frame.
async function checkDataFilters() {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open('/data');
  const visible = await page.locator('.thd-chips').evaluate(async (row) => {
    const choices = [...row.querySelectorAll(':scope > button[aria-pressed]')];
    if (choices.length < 3) return false;
    const top = row.getBoundingClientRect().top;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (const index of [1, 2, 1, 0]) {
      choices[index].click();
      for (let step = 0; step < 5; step++) {
        await frame();
        if (Math.abs(row.getBoundingClientRect().top - top) > 1) return false;
        for (const chip of choices) {
          const style = getComputedStyle(chip);
          if (!chip.isConnected || style.color === style.backgroundColor) return false;
        }
      }
    }
    // On a phone the icons are hidden, so the surface alone has to
    // distinguish the selection even with WebGL unavailable.
    await Promise.all(
      row
        .getAnimations({ subtree: true })
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => {})),
    );
    const chosen = getComputedStyle(choices[0]);
    const other = getComputedStyle(choices[1]);
    return choices[0].ariaPressed === 'true' && chosen.boxShadow !== other.boxShadow;
  });
  if (!visible)
    problems.add(
      'The data filters jump, lose their labels or hide the selection when switching quickly.',
    );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Replacing More with a longer choice used to put its arrow outside the screen.
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 800 });
  const more = page.locator('.thd-chips > button[data-select]');
  await more.click();
  await page.getByRole('option', { name: /Documents/ }).click();
  await page.locator('.thd-chips > button[data-on]').waitFor();
  const fits = await more.evaluate((button) => {
    const row = button.parentElement;
    const label = button.querySelector('.t-chip-text');
    return row.scrollWidth <= row.clientWidth + 1 && label.scrollWidth <= label.clientWidth + 1;
  });
  if (!fits) problems.add('The selection in More overflows the data filters at 320px.');
  // In WebKit the page can be legible through a sheet even with blur enabled.
  // Without WebGL every sheet needs an opaque base below its surface.
  await page.locator('.thd-all[aria-haspopup]').first().click();
  const sheet = page.locator('dialog[open] > .t-sheet:has(.thd-readers)');
  const base = await sheet.evaluate((element) => getComputedStyle(element).backgroundColor);
  if (!base.startsWith('rgb(')) problems.add('The access sheet is translucent without WebGL.');
  if (!(await sheet.locator('h2:focus').count()))
    problems.add('The access sheet focuses an action before a reader has been chosen.');
  await page.keyboard.press('Tab');
  if (!(await sheet.locator('.thd-readers button:focus-visible').count()))
    problems.add('Tab does not show the first action in the access sheet.');
  // At an intermediate phone width one assistant's actions used to drop
  // below its name while the next pair stayed on the same line.
  await page.setViewportSize({ width: 430, height: 800 });
  const aligned = await sheet.locator('.thd-manage:has(a)').evaluateAll((groups) => {
    const wrapped = groups.map((group) => {
      const name = group.previousElementSibling.getBoundingClientRect();
      return group.getBoundingClientRect().top >= name.bottom;
    });
    return wrapped.length >= 2 && new Set(wrapped).size === 1;
  });
  if (!aligned) problems.add('The assistant actions wrap inconsistently in the access sheet.');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  if (original) await page.setViewportSize(original);
  await checkLastChange();
}

// A failed catalog read must not impersonate an empty server or hide the library.
async function checkCatalogFailure() {
  const fresh = await context.newPage();
  try {
    await fresh.addInitScript(() => {
      const send = window.fetch;
      window.fetch = (input, init) => {
        if (new URL(input.url ?? input, location.href).pathname === '/apps.json')
          return Promise.resolve(new Response(null, { status: 503 }));
        return send(input, init);
      };
      window.restoreCatalog = () => {
        window.fetch = send;
      };
    });
    await fresh.goto(site.origin);
    const retry = fresh.locator('.th-apps').getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    if (!(await fresh.locator('.th-library[href="/data"]').isVisible()))
      problems.add('The data library disappeared with the app catalog.');
    await fresh.evaluate(() => window.restoreCatalog());
    await retry.click();
    await fresh.locator('.th-apps a').first().waitFor();
  } finally {
    await fresh.close();
  }
}

// The first press sorted the list but left the same time looking actionable.
// A second press then did nothing. Verify the contents as well as the address.
async function checkLastChange() {
  const time = page.locator('.thd-head button[data-quiet]');
  const heading = page.locator('.thd-head h1');
  const all = await heading.innerText();
  // Fail just this request, before it has a cached answer. The demo can use a service
  // worker or an in-page transport, so intercept the call before it reaches either.
  await page.evaluate(() => {
    const send = window.fetch;
    let first = true;
    window.fetch = (input, init) => {
      const url = new URL(input.url ?? input, location.href);
      if (url.pathname.endsWith('/me/data/records') && JSON.parse(init.body).by === 'changed') {
        if (first) {
          first = false;
          return Promise.reject(new TypeError('Offline'));
        }
        // Return a small first page, then lose the connection on the next one.
        const query = JSON.parse(init.body);
        if (query.after) {
          window.fetch = send;
          return Promise.reject(new TypeError('Offline'));
        }
        return new Promise((resolve) => {
          window.resumeRead = () =>
            resolve(send(input, { ...init, body: JSON.stringify({ ...query, limit: 2 }) }));
        });
      }
      return send(input, init);
    };
  });
  await time.press('Enter');
  const leave = page.getByRole('button', { name: 'Show all', exact: true });
  await leave.waitFor();
  if ((await heading.innerText()) !== 'Latest changes' || (await time.count()))
    problems.add('The last change still looks actionable in Latest changes.');
  if (!(await leave.evaluate((button) => button === document.activeElement)))
    problems.add('Keyboard focus is lost on the way to Latest changes.');
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await retry.waitFor();
  if (await page.locator('.thd-results').count())
    problems.add('A failed sort presents the previous results as Latest changes.');
  await retry.click();
  await page.waitForFunction(() => typeof window.resumeRead === 'function');
  const busy = page.locator('.a-feedback button[aria-busy="true"]');
  await busy.waitFor();
  if (!(await busy.isDisabled())) problems.add('A second retry can start during a pending read.');
  await page.evaluate(() => window.resumeRead());
  const rows = page.locator('.thd-results li');
  const more = page.locator('.thd-results').getByRole('button', { name: 'Try again' });
  await more.waitFor();
  if ((await rows.count()) !== 2) problems.add('Losing the next page erased the first one.');
  await more.click();
  await rows.nth(2).waitFor({ state: 'attached' });
  await leave.click();
  await time.waitFor();
  if ((await heading.innerText()) !== all)
    problems.add('Show all did not restore the data heading.');
}

// A time before a task used to push its name to a different column on every line.
async function checkTaskAlignment() {
  const original = page.viewportSize();
  const tasks = page.locator('[data-group="today"] .d-lines').first();
  await tasks.waitFor();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const aligned = await tasks.evaluate(async (list) => {
      await document.fonts.ready;
      const box = (element) => element.getBoundingClientRect();
      const rows = Array.from(list.querySelectorAll('.d-words'));
      const start = box(rows[0].querySelector('.d-title')).left;
      const demo = box(document.querySelector('.ta-demo'));
      return (
        (innerWidth < 1280 || demo.right <= box(list).left) &&
        rows.every((row) => {
          const title = box(row.querySelector('.d-title'));
          const detail = row.querySelector('small');
          return Math.abs(title.left - start) < 1 && (!detail || box(detail).top >= title.bottom);
        })
      );
    });
    if (!aligned)
      problems.add(`Task names, times or the demo label overlap or drift at ${width}px.`);
  }
  if (original) await page.setViewportSize(original);
}

// Use a separate library so that writing a note or changing the clock cannot affect
// the tour of all pages. Exercise real transitions, even in a browser without a GPU.
async function checkInteraction(path, check) {
  const phone = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 } });
  try {
    await phone.addInitScript(withoutDrawing);
    if (isInApp) await phone.addInitScript(() => delete Navigator.prototype.serviceWorker);
    await phone.route(
      (url) => url.origin !== site.origin && url.protocol.startsWith('http'),
      (route) => route.abort(),
    );
    phone.on('pageerror', ({ message }) => {
      if (!harmless(message)) problems.add(`/${path}/ interaction failed: ${message}`);
    });
    if (path === 'money') await phone.addInitScript(setClock, Date.parse('2027-01-01T12:00:00Z'));
    await phone.goto(`${site.origin}/${path}/`);
    await phone.locator('h1').first().waitFor({ timeout: 40_000 });
    await phone.locator('.ta-demo-welcome').waitFor({ state: 'hidden' });
    await check(phone);
  } catch (error) {
    problems.add(
      `/${path}/ interaction failed at ${new URL(phone.url()).pathname}: ${error.message}`,
    );
  } finally {
    await phone.close();
  }
}

// A January visit puts September of the previous year on the chart. Its longer
// name used to push the next-month button away from a finger between taps.
async function checkMonthTargets(phone) {
  const bars = phone.locator('.m-top .m-bars button:visible');
  await bars.first().waitFor();
  await phone.evaluate(async () => {
    await document.fonts.ready;
  });
  await phone.locator('.m-month').evaluate(async (row) => {
    const boxes = () =>
      Array.from(row.querySelectorAll('button.t-icon-only'), (button) =>
        button.getBoundingClientRect(),
      );
    const original = boxes();
    const months = [...row.closest('.m-top').querySelectorAll('.m-bars button')].filter(
      (button) => button.offsetWidth,
    );
    if (original.length !== 2 || months.length < 2 || months.at(-1).ariaPressed !== 'true')
      throw Error('Expected both arrows and a chart ending in the current month.');
    for (const month of [months[0], months.at(-1)]) {
      month.click();
      const start = performance.now();
      do {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        // A correct final amount can still paint on top of the month or the summary in flight.
        const number = row.closest('.m-top').querySelector('.m-number .t-roll');
        const line = number.getBoundingClientRect();
        for (const digit of number.querySelectorAll(':scope > span > *')) {
          if (getComputedStyle(digit).fontSize !== getComputedStyle(number).fontSize)
            throw Error('A rolling digit took the smaller size of the currency or fraction.');
          const box = digit.getBoundingClientRect();
          for (const y of [line.top - 2, line.bottom + 2]) {
            if (
              box.top < y &&
              box.bottom > y &&
              document.elementsFromPoint(box.left + box.width / 2, y).includes(digit)
            )
              throw Error('A rolling amount escaped its line while changing month.');
          }
        }
        const now = boxes();
        if (
          now.length !== 2 ||
          now.some(
            ({ left, top, width, height }, i) =>
              width < 44 ||
              height < 44 ||
              Math.abs(left - original[i].left) > 1 ||
              Math.abs(top - original[i].top) > 1,
          )
        )
          throw Error(`Month controls moved or shrank while choosing ${month.ariaLabel}.`);
      } while (performance.now() - start < 500);
      if (month.ariaPressed !== 'true') throw Error(`Could not select ${month.ariaLabel}.`);
    }
  });
}

// Back changes the URL before the old editor leaves. Widen that interval and
// force its blur save exactly then. A successful save must not undo Back.
async function checkSaveOnBack(phone) {
  const title = phone.locator('.n-title textarea');
  const wall = phone.locator('.n-wall');
  const name = 'Saved while returning to the list';
  await wall.waitFor();
  await phone.getByRole('button', { name: 'New note', exact: true }).click();
  await title.fill(name);
  await title.evaluate((field) => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (options) => {
      document.startViewTransition = start;
      const update = typeof options === 'function' ? options : options?.update;
      return start({
        types: options?.types,
        update: async () => {
          await new Promise((resolve) => setTimeout(resolve, 500));
          await update?.();
          window.backUpdated = true;
        },
      });
    };
    addEventListener(
      'popstate',
      () => {
        window.focusedOnBack = field.isConnected && document.activeElement === field;
        field.blur();
      },
      { once: true },
    );
    history.back();
  });
  await phone.waitForFunction(() => window.backUpdated, null, { timeout: 8000 });
  if (!(await phone.evaluate(() => window.focusedOnBack)))
    throw Error('The title must still have focus when Back starts.');
  if (new URL(phone.url()).pathname !== '/note/')
    throw Error('Saving the title reopened the editor after Back.');
  const tile = wall.locator('.n-tile').filter({ hasText: name });
  await tile.first().waitFor({ timeout: 8000 });
  if ((await tile.count()) !== 1) throw Error('Back must save exactly one note.');
  await tile.click();
  if ((await title.inputValue()) !== name) throw Error('Reopening the saved note lost its title.');
}

// On a light wall, Close used to shrink the photo onto a black page and only
// then change the entire page back to light. Neither final screenshot showed it.
async function checkPhotoReturn(phone) {
  await phone.emulateMedia({ colorScheme: 'light' });
  const tile = phone.locator('.ph-tile').first();
  await tile.waitFor();
  const wall = await phone.evaluate(
    () => getComputedStyle(document.documentElement).backgroundColor,
  );
  await tile.click();
  const viewer = phone.locator('.ph-room');
  await viewer.locator('[data-now] .ph-frame').waitFor();
  await viewer.evaluate(async (room) => {
    const frame = room.querySelector('[data-now] .ph-frame');
    await Promise.allSettled(
      [...room.getAnimations(), ...frame.getAnimations()].map((a) => a.finished),
    );
  });
  if (isInApp) {
    // A dismissed editor stays mounted for undo. Its dark theme must not.
    await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = phone.locator('dialog[open]');
    await editor.waitFor();
    await phone.keyboard.press('Escape');
    await editor.waitFor({ state: 'detached' });
  }
  const close = viewer.getByRole('button', { name: 'Close', exact: true });
  await close.evaluate(async (button, wall) => {
    const room = button.closest('.ph-room');
    const root = document.documentElement;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const start = performance.now();
    let faded = false;
    room.addEventListener('transitionend', (event) => {
      if (event.target === room && event.propertyName === 'background-color') faded = true;
    });
    button.click();
    do {
      await frame();
      if (getComputedStyle(root).backgroundColor !== wall)
        throw Error('The gallery changed color behind the returning photo.');
      if (root.matches(':active-view-transition'))
        throw Error('Closing the photo started a second page transition.');
      if (performance.now() - start > 5000) throw Error('The photo did not close.');
    } while (room.isConnected);
    if (!faded) throw Error('The photo disappeared before its backdrop finished fading.');
  }, wall);
  await tile.waitFor();
}

const full = new Map();
for (const { path } of chosen) {
  const start = path ? `/${path}/` : '/';
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(start);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (!path) {
    await checkCardHeights();
    await checkCatalogFailure();
    await checkDataFilters();
  }
  if (path === 'todo') await checkTaskAlignment();
  if (path === 'money') await checkInteraction(path, checkMonthTargets);
  if (path === 'note') await checkInteraction(path, checkSaveOnBack);
  if (path === 'photos') await checkInteraction(path, checkPhotoReturn);
  if (!(await page.locator('.ta-demo').isVisible()))
    problems.add(`${start} does not say that it is a demo.`);
}
for (const { path } of chosen) {
  const app = { path, start: path ? `/${path}/` : '/' };
  // On the first visit the examples can come after everything else has been still for a while.
  full.set(app.start, await open(app.start));
  const links = await page.$$eval('a[href]', (all) => all.map(({ href }) => href));
  const pages = pagesOf(apps.find((one) => one.path === path));
  const waiting = [
    // Without a variable part the address is known. The others need an example that leads there.
    ...pages.filter((one) => !one.includes('$') && !/\/(join|pair|setup|connect)$/.test(one)),
    ...pages
      .filter((one) => one.includes('$'))
      .flatMap((one) => {
        const link = links.find((href) => matches(one, new URL(href).pathname));
        return link ? [new URL(link).pathname] : [];
      }),
  ];
  for (const address of waiting) if (!reached.has(address)) await open(address);
}
// On a phone the days of a trip float where the demo says that it is one. Only one of them shows.
if (chosen.some(({ path }) => path === 'trip')) {
  const { width, height } = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await open('/trip/');
  await page
    .getByRole('link', { name: /Seven days in Kyoto/ })
    .first()
    .click();
  await page.locator('.day-rail').waitFor({ state: 'attached' });
  await page.evaluate(() => scrollTo(0, innerHeight * 1.5));
  await page.locator('.day-rail[data-shown]').waitFor();
  if (await page.locator('.ta-demo').isVisible())
    problems.add('The note of the demo peeks out behind the days of a trip.');
  await page.setViewportSize({ width, height });
  // On desktop the floating dates have their own surface. The phone toolbar
  // used to draw a second dark rectangle behind them as soon as the trip moved.
  await page.evaluate(() => scrollTo(0, innerHeight / 3));
  await page.locator('.day-rail[data-shown]').waitFor();
  const covered = await page.locator('.trip-bar').evaluate(async (bar) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const veil = getComputedStyle(bar, '::before');
    return veil.content !== 'none' && veil.display !== 'none' && Number(veil.opacity) > 0;
  });
  if (covered) problems.add('The phone toolbar shades the desktop dates while scrolling a trip.');
  const peeks = await page.locator('.day-rail').evaluate((rail) => {
    if (!CSS.supports('animation-range: exit-crossing 0% exit-crossing 100%')) return false;
    const { left, width, top } = rail.getBoundingClientRect();
    return document
      .elementsFromPoint(left + width / 2, top / 2)
      .some((element) => element.closest('.day, .map-card, .behind-head, .next-card'));
  });
  if (peeks) problems.add('Scrolled content reappears above the desktop dates.');
}
// A trip that an assistant wrote comes without a photo and gets the one of its place, never the one
// that was found for the trip before it.
if (chosen.some(({ path }) => path === 'trip')) {
  await open('/trip/');
  const soon = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const places = [
    ['Kyoto', 'JP', 35.01, 135.77, 'Asia/Tokyo'],
    ['Berlin', 'DE', 52.52, 13.4, 'Europe/Berlin'],
  ];
  const trips = await signedIn(
    places.flatMap(([name, country, latitude, longitude, timeZone], index) => [
      { path: '/v1/zones', body: { name: `Days in ${name}` } },
      {
        path: '/v1/records',
        zone: index * 2,
        body: {
          type: 'tupa.trip',
          payload: {
            title: `Days in ${name}`,
            tripV1: {
              destination: name,
              destinations: [{ name, country, latitude, longitude, timeZone }],
              startDay: soon(20 + index),
              endDay: soon(21 + index),
              timeZone,
            },
          },
        },
      },
    ]),
  );
  await open('/trip/');
  // Each search waits a moment and then asks twice.
  await page.waitForTimeout(4000);
  const [kyoto, berlin] = await signedIn(
    [1, 3].map((at) => ({ path: `/v1/records/${trips[at].id}`, zone: trips[at - 1].id })),
  );
  if (!kyoto.payload.photo) problems.add('A trip to Kyoto without a photo did not get one.');
  if (berlin.payload.photo) problems.add('A trip to Berlin got the photo of another trip.');
}
// What somebody else begins: an invitation, a new phone and an assistant that asks.
if (!only.length || only.includes('home')) {
  for (const what of demoVisits) {
    await open('/');
    // A new phone is not signed in yet.
    expected = (status) => what === 'phone' && status === 401;
    // A visitor may try it more than once.
    await ask({ do: 'visit', what });
    const { next } = await ask({ do: 'visit', what });
    // It brings a secret after the #, which the page takes out of the address.
    await open(next ?? '/');
    expected = () => false;
  }
  for (const situation of demoSituations) {
    if (situation === 'everyday') continue;
    expected = (status) =>
      (situation === 'setup' && status === 401) || (situation === 'failing' && status >= 500);
    await open('/');
    const { next } = await ask({ do: 'change', situation });
    await open(next ?? '/');
    if (situation === 'setup') continue;
    for (const { path } of chosen) {
      if (!path) {
        await open('/data');
        continue;
      }
      const words = await open(`/${path}/`);
      if (situation !== 'empty' || words !== full.get(`/${path}/`)) continue;
      // On a busy computer the examples may have come after that first look, so look once more.
      await ask({ do: 'change', situation: 'everyday' });
      const again = await open(`/${path}/`);
      await ask({ do: 'change', situation });
      if (words === again)
        problems.add(
          `/${path}/ looks the same with and without examples. Give the app addSamples.`,
        );
    }
  }
}
for (const app of chosen)
  for (const one of pagesOf(app))
    if (![...reached].some((path) => matches(one, path)))
      problems.add(`Nothing in the demo leads to ${one}.`);
for (const host of outside) problems.add(`The demo asks ${host}, so it is not all made up.`);

// Right after a release the files of a page can be missing for a moment. It comes back by itself.
for (const kind of ['stylesheet', 'script']) {
  const bare = await context.newPage();
  let loads = 0;
  bare.on('request', (request) => (loads += request.isNavigationRequest() ? 1 : 0));
  await bare.route('**/assets/**', (route) =>
    route.request().resourceType() === kind && loads < 3
      ? route.fulfill({ status: 404, contentType: 'text/html', body: '' })
      : route.fallback(),
  );
  await bare.goto(site.origin);
  await bare.waitForTimeout(6000);
  if (loads !== 3 || !(await bare.locator('h1').count()))
    problems.add(`Without a ${kind} the page loads ${loads} times, not 3.`);
  await bare.close();
}

await browser.close();
site.close();
for (const problem of problems) console.log(`✗ ${problem}`);
console.log(`${reached.size} pages opened in the demo, ${problems.size} problems.`);
process.exitCode = problems.size ? 1 : 0;
