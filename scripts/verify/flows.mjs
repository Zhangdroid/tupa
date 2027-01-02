// Plays the flows of an app in a browser and films them, so that a person can check a feature by
// watching it. A flow is one YAML file in the format of Maestro, which plays the same file on the
// iPhone simulator and on Android. docs/testing/flows.md explains how to write one.
//
//   pnpm check:flows                       every flow of every app, without a film
//   pnpm check:flows trip/new-trip         one flow
//   pnpm check:flows trip --film /tmp/films
//   pnpm check:flows --results /tmp/flows.json   also writes which ones passed
//   pnpm check:flows trip --clock 2026-12-23T16:00Z   at another time, without those that need a server
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { parseAllDocuments } from 'yaml';
import { assistant } from './assistant.mjs';
import { serverModel } from './server-model.mjs';
import { abilities, harmless, notice, setClock, standIns, withoutDrawing } from './abilities.mjs';
import { findBrowser } from './browser.mjs';
import { watchMotion } from './motion-rules.mjs';
import { findProblems } from './screen-rules.mjs';
import { serveApps, startServer } from './serve.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    film: { type: 'string' },
    plain: { type: 'boolean' },
    clock: { type: 'string' },
    results: { type: 'string' },
    root: { type: 'string', default: 'dist/demo' },
  },
});
// Reading a photo in one flow can hold up the other for seconds, on a computer without a graphics card.
const patience = 20_000;
/** Waits until the page has drawn itself this often, for ten seconds at most. */
const framesDrawn = (page, count) =>
  Promise.race([
    page
      .evaluate(async (count) => {
        for (let at = 0; at < count; at++) await new Promise(requestAnimationFrame);
      }, count)
      .catch(() => {}),
    wait(10_000),
  ]);
/** The rules of screen-rules.mjs that count in the middle of a flow. */
const wordRules = new Set([
  'A short label on two lines',
  'A button below its words',
  'Cut off',
  'A field taller than its line',
  'A picture that did not come',
  'An icon above its words',
  'Stacked underlined actions',
]);

const clock = Date.parse(values.clock ?? '');
if (values.clock && !clock) throw Error('--clock needs a time such as 2026-12-23T16:00Z.');

/**
 * A flow with a tag such as `on-2026-12-18` plays on that day, at the present hour. What the examples of
 * a month show depends on how much of it is over: on its first day there is nothing to compare.
 */
const dayOf = ({ tags }) => {
  const day = tags.find((tag) => /^on-\d{4}-\d\d-\d\d$/.test(tag))?.slice(3);
  return day && Date.parse(day + new Date(clock || Date.now()).toISOString().slice(10));
};

const template = 'scripts/new-app/template';
const places = new Map(
  readdirSync('apps', { withFileTypes: true })
    // A website is no app and has no flows.
    .filter(
      (entry) =>
        entry.isDirectory() &&
        JSON.parse(readFileSync(join('apps', entry.name, 'package.json'), 'utf8')).tupa !== false,
    )
    .map(({ name }) => [name, join('apps', name)]),
);
// The start of a new app is tested like an app, once it is built.
if (existsSync(join(template, 'dist/client'))) places.set('sample', template);
const flows = [...places].flatMap(([app, place]) => {
  const folder = join(place, 'flows');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith('.yaml'))
    .map((file) => {
      const [head, steps] = parseAllDocuments(readFileSync(join(folder, file), 'utf8')).map(
        (part) => part.toJS(),
      );
      return {
        app,
        id: `${app}/${file.slice(0, -5)}`,
        name: head.name,
        steps,
        folder,
        tags: head.tags ?? [],
      };
    });
});
const chosen = flows.filter(
  ({ app, id, tags }) =>
    (!positionals.length || positionals.includes(app) || positionals.includes(id)) &&
    // The server would still go by the real time.
    !(values.clock && tags.includes('server')),
);
if (!chosen.length) throw Error('No such flow.');

/** Someone who really speaks, for the model that tells the language. */
const recording = (language) =>
  `data:audio/wav;base64,${readFileSync(`packages/shared/spoken-language/shared/${language}.wav`, 'base64')}`;

/** Maestro compares the whole text and ignores its case. */
const pattern = (text) => new RegExp(`^(?:${text})$`, 'is');

/** Nobody can touch what lies behind an open sheet. */
const inFront = (node) =>
  [...document.querySelectorAll('dialog[open]')].every(
    (sheet) => sheet.contains(node) || !sheet.matches(':modal'),
  );

/** What a person would call by this name: a control first, then words on the page. */
async function find(page, text, within = patience, wordsFirst = false) {
  const name = pattern(text);
  const kinds = [
    ...[
      'button',
      'link',
      'tab',
      'menuitem',
      'textbox',
      'combobox',
      'option',
      'checkbox',
      'radio',
    ].map((role) => page.getByRole(role, { name })),
    page.getByLabel(name),
    page.getByAltText(name),
    page.getByText(name),
  ];
  // Reading needs no control, and a short message may be gone after a long search.
  if (wordsFirst) kinds.reverse();
  const end = Date.now() + within;
  do {
    for (const kind of kinds)
      for (const one of await kind.all())
        // A page that fills may take it away again in between.
        if (
          (await one.isVisible().catch(() => false)) &&
          (await one.evaluate(inFront, undefined, { timeout: 1000 }).catch(() => false))
        )
          return one;
    await page.waitForTimeout(60);
  } while (Date.now() < end);
  throw Error(`“${text}” is not on the screen.`);
}
const textOf = (value) => (typeof value === 'string' ? value : value.text);

/**
 * Finds what a person would touch once it stands still. A page that still moves or fills would put
 * something else under the finger, or take this away again.
 */
async function findStill(page, text, times) {
  const end = Date.now() + patience;
  let found = await find(page, text);
  for (let last, same = 0; same < times; await wait(70)) {
    if (Date.now() > end) throw Error(`“${text}” does not stand still.`);
    await found.scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
    const now = await found.boundingBox({ timeout: 1000 }).catch(() => null);
    if (!now) found = await find(page, text);
    same = now && JSON.stringify(now) === last ? same + 1 : 0;
    last = JSON.stringify(now);
  }
  // While the page was filling, the words of a card may have been there before its link.
  return await find(page, text);
}

/**
 * Finds something and scrolls to it. The page may be drawn again in between, or the button that
 * said “Saved” may leave with its sheet, so it is then looked for once more.
 */
async function bring(page, text, options, wordsFirst = false) {
  const end = Date.now() + patience;
  for (;;) {
    const found = await find(page, text, patience, wordsFirst);
    try {
      return await found.evaluate((node, how) => node.scrollIntoView(how), options, {
        timeout: 1000,
      });
    } catch (error) {
      if (Date.now() > end) throw error;
    }
  }
}

/**
 * The very thing on the page, not a way to find it. “The second Time” is nothing any more once a sheet
 * that closes takes the first one along.
 */
async function whatToTouch(found) {
  const node = await found.elementHandle({ timeout: 1000 });
  const target = await node.evaluateHandle((node) => {
    // Only the words beside such a field are drawn.
    if (['checkbox', 'radio'].includes(node.type)) return node.closest('label') ?? node;
    // A button inside a field, such as the one that takes a place out again, is touched itself.
    if (node.closest('button')) return node;
    // Touching the words above a field reaches the field.
    return node.closest('label')?.querySelector('input, textarea') ?? node;
  });
  return target.asElement();
}

/**
 * A page fades out behind its plus with a picture that lets every touch through, so a browser finds
 * nothing wrong when that picture lies over a bar of the page and its words are hardly there.
 */
function underFade(node) {
  let bar = node;
  while (bar && getComputedStyle(bar).position !== 'fixed') bar = bar.parentElement;
  if (!bar) return false;
  const { x, y, width, height } = node.getBoundingClientRect();
  const hit = () => document.elementFromPoint(x + width / 2, y + height / 2);
  if (!node.contains(hit())) return false;
  const style = document.createElement('style');
  style.textContent = '::before, ::after { pointer-events: auto !important; }';
  document.head.append(style);
  const top = hit();
  style.remove();
  return (
    !bar.contains(top) &&
    ['::before', '::after'].some((part) => {
      const { content, position, opacity } = getComputedStyle(top, part);
      return content !== 'none' && position === 'fixed' && Number(opacity) > 0.1;
    })
  );
}

/** A touch that changes nothing looks broken, however well everything behind it works. */
async function mustChange({ page }, value, touch) {
  const before = await notice(page);
  await touch();
  if (value.retryTapIfNoChange === false) return;
  const end = Date.now() + 2500;
  while ((await notice(page)) === before) {
    if (Date.now() > end) throw Error(`Nothing happened after touching “${textOf(value)}”.`);
    await page.waitForTimeout(80);
  }
}

/** Puts in what a flow leaves open, as Maestro does. */
const fill = (value, { given, copied }) =>
  JSON.parse(
    JSON.stringify(value ?? null).replace(
      /\$\{([\w.]+?)(\.split\(.+?\)\[0\])?\}/g,
      (all, name, first) => {
        const text = name === 'maestro.copiedText' ? copied : given[name];
        const found = first ? text?.split('\n')[0] : text;
        return found === undefined ? all : JSON.stringify(found).slice(1, -1);
      },
    ),
  ) ?? undefined;

/** The browser has one clipboard for all flows at once, so only one of them may paste at a time. */
let pasting = Promise.resolve();
/** Each flow keeps what it copied to itself. Otherwise one could open the link of another. */
function ownClipboard() {
  const { prototype } = Clipboard;
  const write = prototype.writeText;
  window.tupaClipboard = (text) => write.call(navigator.clipboard, text);
  prototype.writeText = (text) => window.tupaCopied(String(text));
}

const commands = {
  async launchApp(stage, value) {
    // Later in a flow this is another phone of the same person.
    if (value?.clearState && stage.launched) {
      // The first one still sends what waits.
      await stage.page.waitForTimeout(2000);
      await stage.next(stage.person);
    }
    stage.launched = true;
    const { page, context, origin, app } = stage;
    // Names as in Maestro. The browser refuses whatever is not allowed here.
    const allowed = Object.entries(value?.permissions ?? {}).flatMap(([name, answer]) =>
      answer === 'allow' ? [name === 'location' ? 'geolocation' : name] : [],
    );
    await context.grantPermissions(['clipboard-read', 'clipboard-write', ...allowed], { origin });
    const voice = value?.arguments?.voice;
    stage.breaks = value?.arguments?.breaks;
    await page.addInitScript((given) => Object.assign(window.tupaStandIns, given), {
      microphone: value?.permissions?.microphone,
      notifications: value?.permissions?.notifications,
      ...value?.arguments,
      ...(voice && { voice: recording(voice) }),
    });
    // The home page of a server is at its root.
    await page.goto(app === 'home' ? origin : `${origin}/${app}/`);
    await page.locator('h1').first().waitFor({ timeout: 20_000 });
    // Without a server of its own a flow plays in the demo, which first has to make its examples.
    if (!stage.person && origin === demo.origin)
      await page.locator('.ta-demo:enabled').waitFor({ state: 'attached', timeout: 60_000 });
  },
  /** Someone else with a phone of their own, who has never seen the app. What was copied stays. */
  async clearState(stage) {
    await stage.next();
  },
  async openLink(stage, value) {
    stage.launched = true;
    const { page } = stage;
    await page.goto(new URL(value.link ?? value, stage.origin).href);
    await page.locator('h1').first().waitFor({ timeout: 20_000 });
  },
  async tapOn(stage, value) {
    const { page } = stage;
    const end = Date.now() + patience;
    for (;;) {
      const target = await whatToTouch(await findStill(page, textOf(value), 2)).catch(() => null);
      const touch = () => target.click({ timeout: patience });
      try {
        if (!target) throw Error(`“${textOf(value)}” is not attached for long enough to touch it.`);
        if (await target.evaluate(underFade))
          throw Error(`“${textOf(value)}” is faded out by what lies over it.`);
        // A form may have put the cursor into its first field already.
        if (await target.evaluate((node) => node === document.activeElement)) await touch();
        else await mustChange(stage, value, touch);
        break;
      } catch (error) {
        // Drawn again, or gone with its sheet, before it was touched. A person looks for it again.
        if (Date.now() > end || !error.message.includes('not attached')) throw error;
      }
    }
    await stage.media;
  },
  /** Chooses one of the first words. The middle may lie between two lines. */
  async doubleTapOn(stage, value) {
    const found = await findStill(stage.page, textOf(value), 2);
    await mustChange(stage, value, () =>
      found.dblclick({ position: { x: 40, y: 14 }, timeout: patience }),
    );
  },
  /** Long enough for a button that has to be held. */
  async longPressOn(stage, value) {
    const found = await (await findStill(stage.page, textOf(value), 6)).elementHandle();
    await mustChange(stage, value, () => found.click({ delay: 2000, timeout: patience }));
  },
  /** On a phone these land in the photo library. Here the next choice of files takes them. */
  async addMedia(stage, value) {
    const files = (value.files ?? value).map((file) => join(stage.folder, file));
    stage.page.once('filechooser', (chooser) => {
      stage.media = chooser.setFiles(files);
      stage.media.catch(() => {});
    });
  },
  async inputText({ page }, value) {
    await page.keyboard.type(String(value?.text ?? value), { delay: 45 });
  },
  async setAirplaneMode(stage, value) {
    const { context, page } = stage;
    const off = value.toLowerCase() === 'enabled';
    stage.isOff = off;
    await context.setOffline(off);
    // The devtools session of the passkeys keeps the browser from telling a page that was opened
    // without a connection.
    if (!off) await page.evaluate(() => dispatchEvent(new Event('online')));
  },
  /** The back button of the browser. */
  async back({ page }) {
    // A page that stays, because something closed instead, never reports that it has loaded.
    await page.evaluate(() => history.back());
  },
  async setClipboard({ page }, value) {
    await page.evaluate((text) => navigator.clipboard.writeText(text), value.text ?? value);
  },
  async pasteText({ page, copied = '' }) {
    const paste = async () => {
      await page.evaluate((text) => window.tupaClipboard(text), copied);
      await page.keyboard.press('ControlOrMeta+V');
    };
    pasting = pasting.then(paste, paste);
    await pasting;
  },
  async eraseText({ page }, value) {
    const count = typeof value === 'number' ? value : (value?.charactersToErase ?? 50);
    // A tap can put the caret halfway through a code. End can leave it there on macOS.
    const whole = await page.evaluate((limit) => {
      const field = document.activeElement;
      return (
        (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        field.value.length > 0 &&
        field.value.length <= limit
      );
    }, count);
    if (whole) {
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      return;
    }
    await page.keyboard.press('End');
    for (let i = 0; i < count; i++) await page.keyboard.press('Backspace');
  },
  async pressKey({ page }, value) {
    await page.keyboard.press(value.key ?? textOf(value));
  },
  async assertVisible({ page }, value) {
    await bring(page, textOf(value), { block: 'nearest' }, true);
  },
  /** Until something is in sight, which is what the flows need of it. */
  async repeat(stage, { while: { notVisible }, commands: steps }) {
    const isThere = () =>
      find(stage.page, notVisible, 0, true).then(
        () => true,
        () => false,
      );
    for (let turn = 0; !(await isThere()); turn++) {
      if (turn === 5) throw Error(`“${notVisible}” did not come into sight.`);
      for (const { command, value } of steps) await commands[command](stage, fill(value, stage));
    }
  },
  async assertNotVisible({ page }, value) {
    const isThere = () =>
      find(page, textOf(value), 0).then(
        () => true,
        () => false,
      );
    // It may still be on its way out.
    const end = Date.now() + patience;
    while ((await isThere()) && Date.now() < end) await page.waitForTimeout(100);
    if (await isThere()) throw Error(`“${textOf(value)}” is still on the screen.`);
  },
  async scrollUntilVisible({ page }, { element }) {
    await bring(page, textOf(element), { behavior: 'smooth', block: 'center' });
  },
  /** Up or down only. A page of the web goes that far without a finger. */
  async swipe({ page }, { start, end }) {
    const { width, height } = page.viewportSize();
    const [from, to] = [start, end].map(
      (place) => (parseFloat(place.split(',')[1]) / 100) * height,
    );
    await page.mouse.move(width / 2, from);
    await page.mouse.wheel(0, from - to);
    await wait(300);
  },
};

/** Commands of other platforms fall away, groups and files become a plain list. */
const flatten = (steps, folder) =>
  steps.flatMap((step) => {
    if (typeof step === 'string') return [{ command: step, value: {} }];
    const [[command, value]] = Object.entries(step);
    // The files that it names lie beside the file that it stands in.
    if (command === 'repeat')
      return [{ command, value: { ...value, commands: flatten(value.commands, folder) } }];
    if (command !== 'runFlow') return [{ command, value, label: value?.label }];
    const { platform } = value.when ?? {};
    if (platform && platform.toLowerCase() !== 'web') return [];
    // The one condition of Maestro that is needed besides: every platform but one.
    if (value.when?.true?.includes("maestro.platform != 'web'")) return [];
    const file = typeof value === 'string' ? value : value.file;
    if (!file) return flatten(value.commands, folder);
    const path = join(folder, file);
    return flatten(parseAllDocuments(readFileSync(path, 'utf8'))[1].toJS(), dirname(path));
  });

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
const demo = await serveApps(values.root, new Map([['sample', resolve(template, 'dist/client')]]));
const browser = await chromium.launch({
  executablePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Every answer of the server takes a second and a half longer, as on a weak connection. */
const slowDown = (context, origin) =>
  context.route(`${origin}/v1/**`, async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    // The page may have gone in the meantime.
    await route.continue().catch(() => {});
  });

/** A film without a dot where the finger lands is hard to follow. */
function showTouches() {
  addEventListener(
    'pointerdown',
    ({ clientX, clientY }) => {
      const dot = document.createElement('div');
      dot.style.cssText = `position:fixed;left:${clientX - 22}px;top:${clientY - 22}px;width:44px;height:44px;border-radius:50%;background:#ff6a3d99;border:2px solid #fff;pointer-events:none`;
      dot.popover = 'manual';
      dot.style.margin = dot.style.padding = 0;
      document.body.append(dot);
      dot.showPopover();
      setTimeout(() => dot.remove(), 900);
    },
    true,
  );
}
/** Signs in before the film starts, because every flow of this kind would begin with the same form. */
async function signIn(context, origin, { email, password }) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.locator('input[name=password]').press('Enter');
  await page.locator('.th-home').waitFor({ timeout: 20_000 });
  await page.close();
}
/** The first file with these words, tests aside. */
const uses = (folder, words) =>
  readdirSync(folder, { recursive: true })
    .filter((file) => /(?<!\.test)\.tsx?$/.test(file))
    .map((file) => join(folder, file))
    .find((file) => words.test(readFileSync(file, 'utf8')));
const folderOf = (id) => values.film && join(values.film, id.replace('/', '-'));
let failed = 0;
const results = [];
const pictures = mkdtempSync(join(tmpdir(), 'tupa-flows-'));
/** What the pages asked of the browser, such as `trip clipboard`. */
const used = new Set();
/** What `node scripts/setup.mjs --link` prints. */
async function setupLink({ origin, bootstrap }) {
  const answer = await fetch(`${origin}/v1/auth/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bootstrap }),
  });
  return `${origin}/setup#${(await answer.json()).ticket}`;
}
/** What the camera of a phone reads from the code on the start page. */
async function pairLink({ origin, person }) {
  const post = async (path, token, body) =>
    (
      await fetch(`${origin}/v1/auth/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
      })
    ).json();
  const { accessToken } = await post('login', undefined, person);
  return `${origin}/pair#${(await post('device/pair', accessToken, {})).code}`;
}
/**
 * A busy computer can make a glide look like a jump, and a day that ends in the middle turns tonight
 * into yesterday. These are played again, alone.
 */
const doubts = [];
/** Which day it is here and in Kyoto, where the trip under way is, `since` this moment. */
const days = (since, start = clock) => {
  const now = start ? start + Date.now() - since : Date.now();
  return [undefined, 'Asia/Tokyo']
    .map((timeZone) => new Date(now).toLocaleDateString('en', { timeZone }))
    .join();
};
async function play(flow, alone = false) {
  const { app, id, name, steps, folder: from, tags } = flow;
  const needsServer = tags.includes('server');
  // A window on a computer, with a mouse.
  const isWide = tags.includes('wide');
  const server = needsServer
    ? await startServer(tags.includes('no-owner') ? { name: '' } : {})
    : demo;
  const { origin } = server;
  const problems = [];
  const began = Date.now();
  const starts = dayOf(flow) || clock;
  const today = days(began, starts);
  const folder = folderOf(id);
  const frames = [];
  if (folder) mkdirSync(join(folder, 'frames'), { recursive: true });
  const stage = { origin, app, folder: from, person: server.person };
  // Taking pictures of the screen makes the frames too long to tell a glide from a jump.
  const watches = !folder;
  const helper = needsServer && (await assistant(origin));
  /** What a flow cannot know, such as an address with a secret in it. */
  stage.given = {
    SERVER: origin,
    EMAIL: server.person?.email,
    PASSWORD: server.person?.password,
    SETUP_LINK: tags.includes('no-owner') && (await setupLink(server)),
    PAIR_LINK: JSON.stringify(steps).includes('PAIR_LINK') && (await pairLink(server)),
    CONNECT_LINK: helper?.link,
  };
  /** A new phone. Only the first one is signed in, and the film goes on with whoever holds it. */
  stage.next = async (person) => {
    await stage.end?.();
    const context = await browser.newContext({
      locale: 'en-US',
      viewport: isWide ? { width: 1280, height: 800 } : { width: 390, height: 844 },
      // Sharp enough for a film, and a computer without a graphics card keeps up.
      deviceScaleFactor: folder ? 1.5 : 1,
      hasTouch: !isWide,
      isMobile: !isWide,
    });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    // Examples only. Nothing depends on the network.
    await context.route(
      (url) => url.origin !== origin && url.protocol.startsWith('http'),
      (route) => route.abort(),
    );
    // The website asks for the address of the server and sends a copied trip on to it.
    await context.route('https://tupa.one/i', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<script>location.replace('${origin}/${app}/' + location.hash)</script>`,
      }),
    );
    if (helper) await context.route(`${helper.origin}/**`, helper.answer);
    if (tags.includes('server-model')) await serverModel(context, origin);
    if (person) await signIn(context, origin, person);
    if (tags.includes('slow')) await slowDown(context, origin);
    const page = await context.newPage();
    page.on('crash', () => problems.push('The page crashed.'));
    page.on('pageerror', ({ message }) => {
      if (!harmless(message)) problems.push(`The page failed: ${message}`);
    });
    page.on('console', (message) => {
      // The browser also reports each request that was refused above or that needs a sign-in.
      // `breaks` makes an error on purpose.
      if (stage.breaks && message.text().includes("(reading 'Mia')")) return;
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
        problems.push(`The page reported: ${message.text()}`);
    });
    page.on('response', (response) => {
      // The demo has its server in the browser. Without a connection that one fails with a 500.
      if (stage.isOff) return;
      // 503 means that something it asks, such as the weather, cannot be reached from here.
      if (response.status() >= 500 && response.status() !== 503)
        problems.push(
          `The server failed: ${response.status()} ${new URL(response.url()).pathname}`,
        );
    });
    await page.exposeFunction('tupaUsed', (ability) => used.add(`${app} ${ability}`));
    await page.exposeFunction('tupaCopied', (text) => {
      stage.copied = text;
    });
    await page.addInitScript(ownClipboard);
    if (starts) await page.addInitScript(setClock, starts);
    await page.addInitScript(standIns);
    // Only a film shows how it looks, and drawing it takes long without a graphics card.
    if (!folder || values.plain) await page.addInitScript(withoutDrawing);
    if (watches) await page.addInitScript(watchMotion);
    const devtools = await context.newCDPSession(page);
    await devtools.send('WebAuthn.enable');
    await devtools.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        ...{ protocol: 'ctap2', transport: 'internal', hasResidentKey: true },
        ...{ hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
      },
    });
    if (folder) {
      await page.addInitScript(showTouches);
      await page.screencast.start({
        size: { width: 584, height: 1266 },
        quality: 90,
        onFrame({ data, timestamp }) {
          const file = `frames/${String(frames.length).padStart(5, '0')}.jpg`;
          writeFileSync(join(folder, file), data);
          frames.push({ file, at: timestamp });
        },
      });
    }
    stage.context = context;
    stage.page = page;
    stage.end = async () => {
      if (folder) await page.screencast.stop();
      await context.close();
    };
  };
  await stage.next(
    tags.includes('signed-out') || tags.includes('no-owner') ? undefined : server.person,
  );
  const report = { id, name, platform: 'Web', steps: [], frames, problems };
  const list = flatten(steps, from);
  /** What jumped since the last touch. A page that has been left in between says nothing. */
  let touched;
  let jumped = 0;
  /** Words that break. The flows open what no link leads to, so screens.mjs never sees it. */
  const readWords = async () => {
    const find = async () => {
      const found = await stage.page.evaluate(findProblems).catch(() => []);
      return found
        .filter(({ rule }) => wordRules.has(rule))
        .map(({ rule, text, detail }) => `${rule}: “${text || detail}”`);
    };
    let found = await find();
    // What is still growing has no room yet. It grows with each picture that is drawn, and a busy
    // computer draws only a few in a second, so time alone does not say when it is done.
    for (let turn = 0; found.length && turn < 3; turn++) {
      // A departing sheet can hide all the clipped words long before 30 frames.
      // Recheck while it closes so a slow display cannot spend the whole Undo
      // interval waiting on text that has already disappeared.
      let drawn = false;
      void framesDrawn(stage.page, 30).then(() => {
        drawn = true;
      });
      do {
        await wait(500);
        const later = await find();
        found = found.filter((one) => later.includes(one));
      } while (found.length && !drawn);
    }
    for (const one of found) if (!problems.includes(one)) problems.push(one);
  };
  const readJumps = async () => {
    if (watches) await readWords();
    if (!touched) return;
    // What has just moved is a jump only if it stays there.
    await wait(120);
    const jumps = await stage.page.evaluate(() => window.tupaMotion.stop()).catch(() => []);
    jumped += jumps.length;
    for (const jump of jumps) problems.push(`${touched}: ${jump}`);
    touched = undefined;
  };
  for (const [at, { command, value, label }] of list.entries()) {
    const step = { label, command, from: Date.now() };
    report.steps.push(step);
    try {
      if (!commands[command]) throw Error(`The browser cannot play “${command}”.`);
      if (/^(tapOn|doubleTapOn|longPressOn|launchApp|clearState|back)$/.test(command))
        await readJumps();
      if (watches && /^(tapOn|doubleTapOn|longPressOn)$/.test(command)) {
        await stage.page.evaluate(() => window.tupaMotion.start());
        touched = label ?? textOf(value);
      }
      await commands[command](stage, fill(value, stage));
    } catch (error) {
      step.error = error.message.split('\n')[0];
      problems.push(`${label ?? command}: ${step.error}`);
      // Playwright tries again and again, and only the last tries say what was in the way.
      const tries = error.message
        .split('\n')
        .slice(1)
        .filter((line) => line.trim());
      problems.push(...tries.slice(-6).map((line) => line.trim().slice(0, 200)));
      const picture = join(pictures, `${id.replace('/', '-')}.png`);
      await stage.page.screenshot({ path: picture }).catch(() => {});
      problems.push(`The screen at that moment: ${picture}`);
    }
    // A film needs the end of each motion, a check does not. Some words are gone soon.
    if (folder && !list[at + 1]?.command.startsWith('assert'))
      await wait(command === 'launchApp' ? 1500 : label ? 700 : 250);
    step.to = Date.now();
    if (step.error) break;
  }
  await readJumps();
  if (folder) {
    await wait(600);
    writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 1));
  }
  await stage.end();
  if (needsServer) server.close();
  const isNextDay = problems.length > 0 && days(began) !== today;
  if (((jumped && jumped === problems.length) || isNextDay) && !alone) {
    doubts.push(flow);
    return;
  }
  if (problems.length) failed++;
  results.push({ id, passed: !problems.length });
  console.log(`${problems.length ? '✗' : '✓'} ${id}: ${name}`);
  for (const problem of problems) console.log(`    ${problem}`);
}
// More of them make each other slow, and a film stutters.
const waiting = [...chosen];
await Promise.all(
  Array.from({ length: values.film ? 2 : 4 }, async () => {
    for (let flow = waiting.shift(); flow; flow = waiting.shift()) await play(flow);
  }),
);
for (const flow of doubts) await play(flow, true);
if (values.results) writeFileSync(values.results, JSON.stringify(results));
await browser.close();
demo.close();
// A test browser lacks some abilities and refuses others, so a feature that needs one can be missing
// or broken without anyone noticing. Therefore each one that an app uses needs a flow.
if (!values.clock)
  for (const [app, place] of places)
    // One flow alone cannot show it.
    if (!positionals.length || positionals.includes(app))
      for (const [ability, inSource] of Object.entries(abilities))
        if (!used.has(`${app} ${ability}`) && uses(join(place, 'web'), inSource)) {
          failed++;
          console.log(
            `✗ ${app} uses ${ability} in ${uses(join(place, 'web'), inSource)}, and no flow does.`,
          );
        }
process.exitCode = failed ? 1 : 0;
