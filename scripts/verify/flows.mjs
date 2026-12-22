// Plays the flows of an app in a browser and films them, so that a person can check a feature by
// watching it. A flow is one YAML file in the format of Maestro, which plays the same file on the
// iPhone simulator and on Android. docs/testing/flows.md explains how to write one.
//
//   pnpm check:flows                       every flow of every app, without a film
//   pnpm check:flows trip/new-trip         one flow
//   pnpm check:flows trip --film /tmp/films
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { parseAllDocuments } from 'yaml';
import { findBrowser } from './browser.mjs';
import { serveApps, startServer } from './serve.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { film: { type: 'string' }, root: { type: 'string', default: 'dist/demo' } },
});
// Reading a photo in one flow can hold up the other for seconds, on a computer without a graphics card.
const patience = 20_000;

const template = 'scripts/new-app/template';
const places = new Map(readdirSync('apps').map((app) => [app, join('apps', app)]));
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
        needsServer: head.tags?.includes('server'),
      };
    });
});
const chosen = positionals.length
  ? flows.filter(({ app, id }) => positionals.includes(app) || positionals.includes(id))
  : flows;
if (!chosen.length) throw Error('No such flow.');

/** Maestro compares the whole text and ignores its case. */
const pattern = (text) => new RegExp(`^(?:${text})$`, 'is');

/** Nobody can touch what lies behind an open sheet. */
const inFront = (node) =>
  [...document.querySelectorAll('dialog[open]')].every(
    (sheet) => sheet.contains(node) || !sheet.matches(':modal'),
  );

/** What a person would call by this name: a control first, then words on the page. */
async function find(page, text, wait = patience) {
  const name = pattern(text);
  const kinds = [
    ...['button', 'link', 'tab', 'menuitem', 'textbox', 'combobox', 'option'].map((role) =>
      page.getByRole(role, { name }),
    ),
    page.getByLabel(name),
    page.getByText(name),
  ];
  const end = Date.now() + wait;
  do {
    for (const kind of kinds)
      for (const one of await kind.all())
        if ((await one.isVisible().catch(() => false)) && (await one.evaluate(inFront))) return one;
    await page.waitForTimeout(60);
  } while (Date.now() < end);
  throw Error(`“${text}” is not on the screen.`);
}
const textOf = (value) => (typeof value === 'string' ? value : value.text);

const commands = {
  async launchApp({ page, origin, app }) {
    // The home page of a server is at its root.
    await page.goto(app === 'home' ? origin : `${origin}/${app}/`);
    await page.locator('h1').first().waitFor({ timeout: 20_000 });
  },
  /** Someone else with a phone of their own, who has never seen the app. What was copied stays. */
  async clearState(stage) {
    stage.copied = await stage.page.evaluate(() => navigator.clipboard.readText());
    await stage.next();
  },
  async openLink({ page, copied }, value) {
    await page.goto((value.link ?? value).replace('${maestro.copiedText}', copied));
    await page.locator('h1').first().waitFor({ timeout: 20_000 });
  },
  async tapOn({ page }, value) {
    const found = await find(page, textOf(value));
    // Touching the words above a field reaches the field.
    const field = found.locator('xpath=ancestor-or-self::label').locator('input, textarea').first();
    await ((await field.count()) ? field : found).click({ timeout: patience });
  },
  /** Long enough for a button that has to be held. */
  async longPressOn({ page }, value) {
    await (await find(page, textOf(value))).click({ delay: 2000, timeout: patience });
  },
  /** On a phone these land in the photo library. Here the next choice of files takes them. */
  async addMedia({ page, folder }, value) {
    const files = (value.files ?? value).map((file) => join(folder, file));
    page.once('filechooser', (chooser) => void chooser.setFiles(files));
  },
  async inputText({ page }, value) {
    await page.keyboard.type(String(value?.text ?? value), { delay: 45 });
  },
  async pressKey({ page }, value) {
    await page.keyboard.press(value.key ?? textOf(value));
  },
  async assertVisible({ page }, value) {
    await (await find(page, textOf(value))).scrollIntoViewIfNeeded({ timeout: patience });
  },
  async assertNotVisible({ page }, value) {
    const there = await find(page, textOf(value), 0).catch(() => undefined);
    if (there) throw Error(`“${textOf(value)}” is still on the screen.`);
  },
  async scrollUntilVisible({ page }, { element }) {
    const found = await find(page, textOf(element));
    await found.evaluate((node) => node.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  },
};

/** Commands of other platforms fall away, groups become a plain list. */
const flatten = (steps) =>
  steps.flatMap((step) => {
    if (typeof step === 'string') return [{ command: step, value: {} }];
    const [[command, value]] = Object.entries(step);
    if (command !== 'runFlow') return [{ command, value, label: value?.label }];
    const { platform } = value.when ?? {};
    return platform && platform.toLowerCase() !== 'web' ? [] : flatten(value.commands);
  });

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
const demo = await serveApps(values.root, new Map([['sample', resolve(template, 'dist/client')]]));
const browser = await chromium.launch({
  executablePath,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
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
const folderOf = (id) => values.film && join(values.film, id.replace('/', '-'));
let failed = 0;
async function play({ app, id, name, steps, folder: from, needsServer }) {
  const server = needsServer ? await startServer() : demo;
  const { origin } = server;
  const problems = [];
  const folder = folderOf(id);
  const frames = [];
  if (folder) mkdirSync(join(folder, 'frames'), { recursive: true });
  const stage = { origin, app, folder: from };
  /** A new phone. Only the first one is signed in, and the film goes on with whoever holds it. */
  stage.next = async () => {
    const { person } = stage.context ? {} : server;
    await stage.end?.();
    const context = await browser.newContext({
      locale: 'en-US',
      viewport: { width: 390, height: 844 },
      // Sharp enough for a film, and a computer without a graphics card keeps up.
      deviceScaleFactor: folder ? 1.5 : 1,
      hasTouch: true,
      isMobile: true,
    });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    // Examples only. Nothing depends on the network.
    await context.route(
      (url) => url.origin !== origin && url.protocol.startsWith('http'),
      (route) => route.abort(),
    );
    if (person) await signIn(context, origin, person);
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(`The page failed: ${error.message}`));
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
  await stage.next();
  const report = { name, platform: 'Web', steps: [], frames, problems };
  for (const { command, value, label } of flatten(steps)) {
    const step = { label, command, from: Date.now() };
    report.steps.push(step);
    try {
      if (!commands[command]) throw Error(`The browser cannot play “${command}”.`);
      await commands[command](stage, value);
    } catch (error) {
      step.error = error.message.split('\n')[0];
      problems.push(`${label ?? command}: ${step.error}`);
    }
    // A film needs the end of each motion, a check does not.
    if (folder) await stage.page.waitForTimeout(command === 'launchApp' ? 1500 : label ? 700 : 250);
    step.to = Date.now();
    if (step.error) break;
  }
  if (folder) {
    await stage.page.waitForTimeout(600);
    writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 1));
  }
  await stage.end();
  if (needsServer) server.close();
  if (problems.length) failed++;
  console.log(`${problems.length ? '✗' : '✓'} ${id}: ${name}`);
  for (const problem of problems) console.log(`    ${problem}`);
}
// Two at a time. More of them make each other slow, and a film stutters.
const waiting = [...chosen];
await Promise.all(
  [1, 2].map(async () => {
    for (let flow = waiting.shift(); flow; flow = waiting.shift()) await play(flow);
  }),
);
await browser.close();
demo.close();
process.exitCode = failed ? 1 : 0;
