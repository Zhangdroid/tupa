/*
 * Takes the pictures of the real apps for the docs, in both languages, light and dark:
 *
 *   node scripts/build.mjs && node scripts/build-web.mjs && node scripts/build-web.mjs --demo
 *   (cd scripts/new-app/template && VITE_TUPA_DEMO=1 node ../../../node_modules/vite/bin/vite.js build)
 *   node apps/site/scripts/shots.mjs              all of them
 *   node apps/site/scripts/shots.mjs trip setup   only these groups
 *   pnpm fix
 *
 * The group `story` takes the two films of the home page and needs ffmpeg.
 *
 * Everything in them is made up. Trip comes from the public demo. What needs a server comes from a
 * new one that starts for this and is erased afterwards. Run it from the root of the repository,
 * again whenever a screen has changed. Photos load from Unsplash, so it needs a connection.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { findBrowser } from '../../../scripts/verify/browser.mjs';
import { serveApps, startServer } from '../../../scripts/verify/serve.mjs';

const out = 'apps/site/src/docs/shots';
mkdirSync(out, { recursive: true });
const list = `${out}/shots.json`;
let known = {};
try {
  known = JSON.parse(readFileSync(list, 'utf8'));
} catch {
  // The first run starts with nothing.
}

const LANGS = {
  en: { locale: 'en-US', file: 'en' },
  zh: { locale: 'zh-CN', file: 'zh-Hans' },
};
const PHONE = { width: 390, height: 780 };
const WINDOW = { width: 960, height: 720 };
/** The address that the docs name, whatever port the server got. */
const ADDRESS = 'http://localhost:8787';
/** The same server at an address that a phone could reach, where the start page shows a code. */
const OUTSIDE = 'https://tupa.example.com';
/** An afternoon in Kyoto in spring, so the pictures of Trip are the same each time. */
const SPRING = new Date('2027-04-06T17:00:00+09:00');
/** A time zone where it is morning now. The clock of a server cannot be set. */
const morning = () => {
  const ahead = ((10 - new Date().getUTCHours() + 36) % 24) - 12;
  return ahead ? `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}` : 'UTC';
};

// The messages of the home app import files the way that a bundler reads them.
registerHooks({
  resolve: (specifier, context, next) => {
    const isBare = specifier.startsWith('.') && !/\.\w+$/.test(specifier);
    const found = next(isBare ? `${specifier}.ts` : specifier, context);
    return found.url.endsWith('.json') ? { ...found, importAttributes: { type: 'json' } } : found;
  },
});
const json = (path, lang) => JSON.parse(readFileSync(`${path}/${LANGS[lang].file}.json`, 'utf8'));
const load = async (path, lang) =>
  (await import(new URL(`../../../${path}/${LANGS[lang].file}.ts`, import.meta.url))).default;
const wordsOf = async (lang) => ({
  trip: json('apps/trip/shared/messages', lang),
  shared: json('packages/messages', lang),
  home: await load('apps/home/src/messages', lang),
  account: await load('packages/account/src/messages', lang),
  talk: (await import('../../../packages/assistant/src/messages.ts')).assistantTexts(
    json('packages/messages/assistant', lang),
  ),
});

/** Waits until nothing moves any more, and every picture is there. */
const settle = async (page) => {
  await page.evaluate(async () => {
    let last = '';
    const end = performance.now() + 5000;
    for (let same = 0; performance.now() < end && same < 3;) {
      await new Promise((done) => setTimeout(done, 120));
      const now = [...document.querySelectorAll('body *')]
        .map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [x, y, width, height].map(Math.round).join();
        })
        .join(';');
      const loading = [...document.images].some(
        (image) => !image.complete && image.loading !== 'lazy',
      );
      same = now === last && !loading ? same + 1 : 0;
      last = now;
    }
  });
  // The grain of a scene comes a little later, and nothing on the page says when.
  const hasScene = await page.locator('.t-canvas').filter({ visible: true }).count();
  await page.waitForTimeout(hasScene ? 3000 : 500);
};

/** The lowest line on the screen that cuts through no words, buttons or cards. */
const lowestGap = (page) =>
  page.evaluate(() => {
    const room = 14;
    const parts = [...document.querySelectorAll('button, a, img, svg, input, .t-card, canvas')]
      .filter((part) => part.checkVisibility({ opacityProperty: true }))
      .map((part) => part.getBoundingClientRect());
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (texts.nextNode()) {
      if (!texts.currentNode.data.trim() || !texts.currentNode.parentElement.checkVisibility())
        continue;
      range.selectNodeContents(texts.currentNode);
      parts.push(range.getBoundingClientRect());
    }
    const cut = (y) =>
      parts.some(
        ({ top, bottom, height }) =>
          // What fills the screen, such as the glass, is always cut.
          height && height < innerHeight * 0.7 && top < y + 2 && bottom > y - room,
      );
    let y = innerHeight;
    while (y > innerHeight / 2 && cut(y)) y -= 1;
    return y > innerHeight / 2 ? y : innerHeight;
  });

/**
 * One picture in both colors. `marks` are the things to press, and the page draws a ring around
 * them. `of` cuts out one thing with some room around it, and `whole` ends the picture where
 * nothing is cut in half.
 */
const camera =
  (page, lang) =>
  async (name, { marks = [], of, room = 24, whole = false } = {}) => {
    const { width, height: full } = page.viewportSize();
    let light;
    let end;
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await settle(page);
      end ??= whole ? await lowestGap(page) : full;
      let clip = { x: 0, y: 0, width, height: end };
      if (of) {
        const box = await of.boundingBox();
        const x = Math.max(0, box.x - room);
        const y = Math.max(0, box.y - room);
        clip = {
          ...{ x, y },
          width: Math.min(width, box.x + box.width + room) - x,
          // Below the edge of a sheet the page behind it shows.
          height: Math.min(full, box.y + box.height + (room || -8)) - y,
        };
      }
      const cdp = await page.context().newCDPSession(page);
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'webp',
        quality: 80,
        // It counts from the top of the page, and not from what is in view.
        clip: { ...clip, y: clip.y + (await page.evaluate(() => scrollY)), scale: 1 },
      });
      await cdp.detach();
      const file = `${out}/${name}.${lang}.${scheme}.webp`;
      // A page on a photo looks the same in both, so one file is enough.
      if (scheme === 'dark' && data === light) {
        rmSync(file, { force: true });
        continue;
      }
      writeFileSync(file, Buffer.from(data, 'base64'));
      if (scheme === 'dark') continue;
      light = data;
      const at = [];
      for (const mark of marks) {
        const box = await mark.first().boundingBox();
        if (!box) throw Error(`${name}: a mark is not on the screen.`);
        const part = (value, whole) => Math.round((value / whole) * 1e4) / 1e4;
        at.push([
          part(box.x - clip.x, clip.width),
          part(box.y - clip.y, clip.height),
          part(box.width, clip.width),
          part(box.height, clip.height),
        ]);
      }
      known[name] ??= {};
      known[name][lang] = {
        size: [clip.width, clip.height].map(Math.round),
        frame: of ? (room ? 'piece' : 'sheet') : width < WINDOW.width ? 'phone' : 'window',
        marks: at,
      };
    }
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    console.log(`${name} ${lang}`);
  };

const open = async (lang, { port, viewport = PHONE, ...more } = {}) => {
  const browser = await chromium.launch({
    executablePath: findBrowser(),
    args: [
      ...['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      ...(port ? [`--host-resolver-rules=MAP localhost:8787 127.0.0.1:${port}`] : []),
    ],
  });
  const context = await browser.newContext({
    locale: LANGS[lang].locale,
    viewport,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    ...more,
  });
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  return { browser, context, page };
};
const byText = (page, text) => page.getByText(text, { exact: true }).filter({ visible: true });
const button = (page, name) =>
  page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();

/** Signs in to a server that has an account. */
const signIn = async (page, { email, password }) => {
  await page.goto(ADDRESS);
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.locator('input[name=password]').press('Enter');
  await page.locator('.th-home').waitFor();
  // Without a choice every new server gives Alex another face.
  await page.goto(`${ADDRESS}/settings`);
  await page.locator('[data-window="you"], .t-arches [data-first]').first().click();
  // Its picture lies over the field.
  await page.getByRole('radio', { name: '🐧' }).click({ force: true });
  await page.waitForTimeout(1500);
  await page.goto(ADDRESS);
  await page.locator('.th-home').waitFor();
};
/** Puts the example trips on a real server, with the button that test servers have. */
const addExamples = async (page, examples) => {
  const asTest = (route) => route.fulfill({ json: { open: false, sandbox: true } });
  await page.route('**/v1/auth/setup', asTest);
  await page.goto(`${ADDRESS}/trip/settings`);
  // The plus may have the same name, but no words on it.
  await page.getByRole('button').filter({ hasText: examples.add }).last().click();
  await page.waitForTimeout(3000);
  await page.unroute('**/v1/auth/setup', asTest);
};

/** Someone adds a plan, and the assistant answers with it. The films of the home page. */
const STORY = {
  en: {
    plan: 'Coffee tomorrow at 3 pm',
    ask: 'What are we doing tomorrow afternoon?',
    answer:
      'Coffee at 3:00 PM. You are free from 1:30 PM, and the tea ceremony is not until 7:00 PM.',
  },
  zh: {
    plan: '明天下午三点喝咖啡',
    ask: '明天下午有什么安排？',
    answer: '下午三点喝咖啡。一点半吃完汤豆腐就有空，茶道体验要到晚上七点。',
  },
};
const SAID = {
  en: {
    ask: 'It will rain on our last day. Any idea?',
    plan: 'Nishiki Market, all under one roof',
    idea: 'Kyoto Railway Museum',
    answer: 'Two places where you stay dry. The market has a day, the museum can wait.',
  },
  zh: {
    ask: '最后一天要下雨，有什么好主意？',
    plan: '逛锦市场，全程有顶棚',
    idea: '京都铁道博物馆',
    answer: '找到两个淋不到雨的地方。市场排在那天，博物馆先放着备选。',
  },
};
/**
 * Stands in for a model at home, so no question leaves this computer. It reads the trip and then
 * proposes two changes, as a real model would.
 */
const startModel = () =>
  new Promise((done, fail) => {
    const answer = ({ messages }) => {
      const said = SAID[JSON.stringify(messages).includes(SAID.zh.ask) ? 'zh' : 'en'];
      const story = Object.values(STORY).find(({ ask }) => JSON.stringify(messages).includes(ask));
      const results = messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
      const call = (name, args) => ({ tool_calls: [{ function: { name, arguments: args } }] });
      if (!results.length) return call('list_trips', {});
      if (story) return { content: story.answer };
      const trips = JSON.parse(results[0]).trips;
      const { id, endDay } = trips.find(({ title }) => /Kyoto|京都/.test(title));
      return results.length > 1
        ? { content: said.answer }
        : call('propose_trip_changes', {
            trip: id,
            addPlans: [{ title: said.plan, kind: 'activity', day: endDay, time: '10:30' }],
            addIdeas: [{ title: said.idea, kind: 'activity' }],
          });
    };
    const server = createServer(async (request, response) => {
      if (request.url === '/api/tags')
        return response.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }] }));
      let body = '';
      for await (const part of request) body += part;
      const message = { role: 'assistant', content: '', ...answer(JSON.parse(body)) };
      response.end(JSON.stringify({ message, done: true, done_reason: 'stop' }) + '\n');
    });
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () =>
      done({ address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }),
    );
  });

/** Lets the assistant of this server use the model that stands in. */
const useModel = async (page, model, talk, onOpen) => {
  await page.goto(`${ADDRESS}/settings`);
  const section = page.locator('.ts-section');
  await section.getByRole('button').first().click();
  await settle(page);
  await onOpen?.(section);
  await section.getByText(talk.providers.anthropic, { exact: true }).first().click();
  await page.getByRole('option', { name: talk.providers.own }).click();
  await section.getByLabel(talk.address).fill(model.address);
  await button(section, talk.check).click();
  await button(section, talk.done).waitFor();
};

/** Frames in a second of a film. */
const FPS = 25;
/**
 * Films a page. `acts` are what happens after so many seconds, and the last one only ends the film. The clock
 * of the page stands still between two frames, and so do its styles.
 */
const record = async (page, name, lang, acts) => {
  const folder = `${tmpdir()}/tupa-film-${name}-${lang}`;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const step = 1000 / FPS;
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
  const left = [...acts];
  for (let frame = 0; left.length; frame++) {
    while (left[0]?.[0] <= frame / FPS) await left.shift()[1]?.();
    await page.clock.runFor(step);
    await page.evaluate((by) => {
      for (const one of document.getAnimations()) {
        // One that follows the scroll needs no clock.
        if (one.timeline !== document.timeline) continue;
        const { endTime } = one.effect.getComputedTiming();
        const next = Number(one.currentTime ?? 0) + by;
        if (next >= endTime) one.finish();
        else {
          if (one.playState !== 'paused') one.pause();
          one.currentTime = next;
        }
      }
    }, step);
    await page.screenshot({
      path: `${folder}/${String(frame).padStart(4, '0')}.jpg`,
      ...{ type: 'jpeg', quality: 95 },
    });
  }
  // The page shows how a film begins and ends while it does not play.
  const films = fileURLToPath(new URL('../src/films', import.meta.url));
  mkdirSync(films, { recursive: true });
  const count = readdirSync(folder).length;
  const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
  const still = (frame, to) =>
    ffmpeg(
      ...['-i', `${folder}/${String(frame).padStart(4, '0')}.jpg`],
      ...['-vf', 'scale=640:-1', '-quality', '86', `${films}/${to}`],
    );
  still(0, `${name}.first.${lang}.webp`);
  still(count - 1, `${name}.${lang}.webp`);
  ffmpeg(
    ...['-framerate', String(FPS), '-i', `${folder}/%04d.jpg`],
    ...['-vf', 'scale=640:1280:flags=lanczos,format=yuv420p', '-c:v', 'libx264'],
    ...['-preset', 'veryslow', '-crf', '25', '-tune', 'animation', '-movflags', '+faststart'],
    `${films}/${name}.${lang}.mp4`,
  );
  rmSync(folder, { recursive: true });
};

/** Runs with a server of its own that has an account, and with its owner signed in. */
const withServer = (work) => async (lang) => {
  const server = await startServer({
    ...{ name: 'Alex', email: 'alex@example.com', address: ADDRESS },
    settings: { TUPA_CONNECT_PAGE: `${ADDRESS}/connect` },
  });
  const opened = await open(lang, {
    ...{ port: server.port, timezoneId: 'Europe/London', viewport: WINDOW },
  });
  const { browser, page } = opened;
  try {
    // The same day as in the pictures of Trip.
    await page.clock.setFixedTime(SPRING);
    await signIn(page, server.person);
    await work({
      ...opened,
      port: server.port,
      lang,
      take: camera(page, lang),
      ...(await wordsOf(lang)),
    });
  } finally {
    await browser.close();
    server.close();
  }
};

const GROUPS = {
  /** The first pages of a new server. */
  async setup(lang) {
    const server = await startServer({ name: '', address: ADDRESS });
    const { browser, page } = await open(lang, { port: server.port, timezoneId: morning() });
    const { home } = await wordsOf(lang);
    const take = camera(page, lang);
    try {
      const { ticket } = await (
        await fetch(`http://localhost:${server.port}/v1/auth/setup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bootstrap: server.bootstrap }),
        })
      ).json();
      // Every button is in view on a large phone.
      await page.setViewportSize({ width: 440, height: 956 });
      await page.goto(`${ADDRESS}/setup#${ticket}`);
      await page.locator('input[name=name]').fill('Alex');
      await page.locator('input[name=email]').fill('alex@example.com');
      await take('setup', { marks: [button(page, home.createWithPasskey)] });
      // Not earlier, because taking a picture ends it.
      const devtools = await page.context().newCDPSession(page);
      await devtools.send('WebAuthn.enable');
      await devtools.send('WebAuthn.addVirtualAuthenticator', {
        options: {
          ...{ protocol: 'ctap2', transport: 'internal', hasResidentKey: true },
          ...{ hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
        },
      });
      await button(page, home.createWithPasskey).click();
      await page.locator('.ta-codes').waitFor();
      await take('setup-codes');
    } finally {
      await browser.close();
      server.close();
    }
  },

  /** The first example trip, which is under way. */
  async trip(lang) {
    const demo = await serveApps('dist/demo');
    const { browser, page } = await open(lang, { timezoneId: 'Asia/Tokyo' });
    const { trip, shared } = await wordsOf(lang);
    const take = camera(page, lang);
    const plus = async (item) => {
      await button(page, trip.nav.add ?? shared.nav.add).click();
      await settle(page);
      if (!item) return;
      await byText(page, item).last().click();
      await settle(page);
    };
    try {
      await page.clock.setFixedTime(SPRING);
      const home = `${demo.origin}/trip/`;
      await page.goto(home);
      await page.locator('a[href*="view=plan"]').first().waitFor();
      await settle(page);
      const links = await page.$$eval('a[href*="view=plan"]:not([href*="day="])', (all) =>
        all.map(({ href }) => href),
      );
      await plus(trip.nav.trip);
      await page.getByLabel(trip.form.destination).first().click();
      await page.keyboard.type(lang === 'zh' ? '里斯本' : 'Lisbon');
      await take('trip-new', { marks: [button(page, trip.form.create)] });

      const at = (view) => links[0].replace('view=plan', `view=${view}`);
      await page.goto(at('plan'));
      await page.locator('.day[data-today]').evaluate((day) => {
        scrollBy(0, day.getBoundingClientRect().top - 76);
      });
      await take('trip-plan');
      for (const view of ['ideas', 'money', 'list']) {
        await page.goto(at(view));
        await take(`trip-${view}`);
      }
      await page.goto(at('plan'));
      await plus();
      await page.keyboard.type(
        lang === 'zh' ? '明晚七点和小满吃寿司' : 'Dinner with Mia tomorrow at 7',
      );
      await take('trip-say', { marks: [page.locator('.add-line .t-field-box')] });
      // The one trip without a photo.
      await page.goto(home);
      await page
        .getByRole('link', { name: /Santorini|圣托里尼/ })
        .first()
        .click();
      await page.waitForURL(/view=plan/);
      await take('trip-drawn');
    } finally {
      await browser.close();
      demo.close();
    }
  },

  /** What `pnpm new-app` makes, before anything is changed. */
  async sample(lang) {
    const folder = 'scripts/new-app/template/dist/client';
    const demo = await serveApps('dist/demo', new Map([['sample', resolve(folder)]]));
    const { browser, page } = await open(lang, { timezoneId: morning() });
    try {
      await page.goto(`${demo.origin}/sample/`);
      await page.locator('.t-dock, [class*="dock"]').first().waitFor();
      await camera(page, lang)('new-app');
    } finally {
      await browser.close();
      demo.close();
    }
  },
  /** The home page of a server, and everything that someone keeps there. */
  home: withServer(async ({ page, port, take, home, shared }) => {
    await addExamples(page, shared.examples);
    await page.goto(ADDRESS);
    await take('home', { marks: [page.locator('.th-apps a').first()], whole: true });
    const [phone, connect] = [home.showCode, home.showAddress];
    const tool = page.locator('.th-tools > div').first();
    await page.setViewportSize(PHONE);
    await tool.evaluate((row) => row.scrollIntoView({ block: 'center' }));
    await take('home-tools', { of: tool, marks: [button(page, phone)] });
    await page.route(`${OUTSIDE}/**`, async (route) => {
      const url = route.request().url().replace(OUTSIDE, `http://localhost:${port}`);
      await route.fulfill({ response: await route.fetch({ url }) });
    });
    // The server sets the end of a code, and the day of a file, by its own clock.
    await page.clock.setFixedTime(new Date());
    // The session comes along, because the requests above carry the cookie of the server.
    await page.goto(OUTSIDE);
    await button(page, phone).click();
    await take('home-code', { of: page.locator('dialog[open] .t-sheet'), room: 0 });
    await page.goto(OUTSIDE);
    await button(page, connect).click();
    await take('home-address', { of: page.locator('dialog[open] .t-sheet'), room: 0 });

    // Everything someone keeps, with a few files of their own.
    await page.setViewportSize(WINDOW);
    await page.goto(`${ADDRESS}/data`);
    const files = ['Evening in Uji.HEIC', 'Morning walk.jpg', 'Train ticket.pdf'];
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.thd-tools button, .t-add-toggle').last().click();
    await (await chooser).setFiles(files.map((file) => `apps/home/flows/media/${file}`));
    await page.waitForTimeout(4000);
    await page.goto(`${ADDRESS}/data`);
    await take('data', { whole: true });
  }),
  /** Bringing someone into a trip. */
  share: withServer(async ({ browser, page, lang, take, trip, shared }) => {
    await addExamples(page, shared.examples);
    await page.setViewportSize(PHONE);
    await page.goto(`${ADDRESS}/trip/`);
    await page.locator('a[href*="view=plan"]').first().click();
    await button(page, trip.form.people).click();
    await take('trip-people', { marks: [button(page, trip.people.invite)] });
    const made = page.waitForResponse(
      (response) => /invites$/.test(response.url()) && response.request().method() === 'POST',
    );
    await button(page, trip.people.invite).click();
    const { link } = await (await made).json();
    await take('trip-invite');

    // Someone else opens the link.
    const other = await browser.newContext({
      ...{ locale: LANGS[lang].locale, viewport: PHONE, deviceScaleFactor: 2 },
      ...{ reducedMotion: 'reduce', timezoneId: morning() },
    });
    const guest = await other.newPage();
    await guest.goto(link);
    await guest.locator('input[name=name]').waitFor();
    await camera(guest, lang)('join');
    await other.close();
  }),
  /** The settings, and assistants from outside and inside. */
  ai: withServer(async ({ context, page, take, home }) => {
    await page.setViewportSize(PHONE);
    await page.goto(`${ADDRESS}/settings`);
    await take('settings', { whole: true });
    const callback = 'https://claude.ai/api/mcp/auth_callback';
    const registered = await page.evaluate(async (address) => {
      const response = await fetch('/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...{ redirect_uris: [address], client_name: 'Claude' },
          token_endpoint_auth_method: 'none',
        }),
      });
      return response.json();
    }, callback);
    const verifier = randomBytes(32).toString('base64url');
    const request = new URLSearchParams({
      ...{ response_type: 'code', client_id: registered.client_id },
      redirect_uri: callback,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...{ state: 'docs', scope: 'mcp', resource: `${ADDRESS}/mcp` },
    });
    await context.route('https://claude.ai/**', (route) => route.fulfill({ body: '' }));
    await page.goto(`${ADDRESS}/connect?${request}`);
    const table = page.locator('.th-access');
    const boxes = table.getByRole('checkbox');
    await boxes.first().waitFor();
    for (const box of await table.getByRole('checkbox', { name: /^Trip/ }).all())
      await box.press('Space');
    // The first line is for everything. Its box and the first of Trip are above the others.
    for (const at of [4, 6]) await boxes.nth(at).press('Space');
    await page.evaluate(() => document.activeElement?.blur());
    // High enough for the whole table.
    await page.setViewportSize({ ...PHONE, height: 1400 });
    await settle(page);
    await take('connect', { of: table, room: 14 });
    await button(page, home.connectAllow).click();
    await page.waitForURL('https://claude.ai/**');
    const code = new URL(page.url()).searchParams.get('code');
    await page.setViewportSize(PHONE);
    await page.goto(`${ADDRESS}/settings`);
    // Claude does this. The connection starts to count here.
    await page.evaluate(
      async (body) => {
        const response = await fetch('/oauth/token', {
          method: 'POST',
          body: new URLSearchParams(body),
        });
        if (!response.ok) throw Error(`No connection: ${await response.text()}`);
      },
      {
        ...{ grant_type: 'authorization_code', code, code_verifier: verifier },
        ...{ client_id: registered.client_id, redirect_uri: callback },
        resource: `${ADDRESS}/mcp`,
      },
    );
    await page.reload();
    // A window of the house, and below the wall what is behind it.
    await page.locator('[data-window="connections"]').click();
    const behind = page.locator('.ta-window-body');
    await behind.waitFor();
    await settle(page);
    await behind.scrollIntoViewIfNeeded();
    await take('connected', {
      of: behind,
      room: 14,
      marks: [behind.locator('.ta-row-ways').first()],
    });
  }),
  /**
   * The two films of the home page: someone adds a plan in Trip, and the assistant answers with it.
   * The time of the page is stepped by hand, so every frame is sharp and nothing stutters.
   */
  story: withServer(async ({ context, page, lang, shared, trip, talk }) => {
    const model = await startModel();
    try {
      await addExamples(page, shared.examples);
      await page.setViewportSize(PHONE);
      await useModel(page, model, talk);
      const { plan, ask, answer } = STORY[lang];
      await context.clock.install({ time: SPRING });
      const film = async (name, open, acts) => {
        const own = await context.newPage();
        await own.setViewportSize(PHONE);
        await own.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
        await own.goto(`${ADDRESS}/trip/`);
        await open(own);
        await record(own, name, lang, acts(own));
        // All pages of a browser share one clock, and the next film needs it to run.
        await own.clock.resume();
        await own.close();
      };
      const enter = async (own) => {
        await own.locator('a[href*="view=plan"]:not([href*="day="])').first().click();
        await own.locator('.day[data-today]').waitFor();
        await settle(own);
        await own.waitForTimeout(2500);
        await own
          .locator('.day[data-today]')
          .evaluate((day) => scrollBy(0, day.nextElementSibling.getBoundingClientRect().top - 76));
        await settle(own);
        await own.waitForTimeout(1500);
      };
      const letters = (own, text, from, pace) =>
        [...text].map((letter, i) => [from + i * pace, () => own.keyboard.insertText(letter)]);
      const pace = lang === 'zh' ? 0.11 : 0.055;
      const typed = 1.15 + plan.length * pace;
      await film('add', enter, (own) => [
        [0.35, () => button(own, trip.nav.add ?? shared.nav.add).click({ noWaitAfter: true })],
        ...letters(own, plan, 1.15, pace),
        [
          typed + 1.1,
          () => own.locator('dialog[open] button').filter({ visible: true }).last().click(),
        ],
        [typed + 3.2],
      ]);
      const asked = 0.5 + ask.length * pace;
      await film(
        'ask',
        async (own) => {
          await own.locator('a[href*="view=plan"]').first().waitFor({ timeout: 90_000 });
          await settle(own);
          await button(own, talk.open).click();
          await settle(own);
        },
        (own) => [
          [0.1, () => own.getByLabel(talk.ask).focus()],
          ...letters(own, ask, 0.4, pace),
          [asked + 0.4, () => button(own, talk.send).click()],
          [asked + 3.4],
        ],
      );
    } finally {
      model.close();
    }
  }),
  /** The assistant inside the apps. */
  assistant: withServer(async ({ page, lang, take, shared, talk }) => {
    const model = await startModel();
    try {
      await addExamples(page, shared.examples);
      await page.setViewportSize(PHONE);
      await useModel(page, model, talk, async (section) => {
        await section.scrollIntoViewIfNeeded();
        await take('assistant-setup', { of: section, room: 8 });
      });
      await page.goto(`${ADDRESS}/trip/`);
      await settle(page);
      await button(page, talk.open).click();
      await page.getByLabel(talk.ask).fill(SAID[lang].ask);
      await button(page, talk.send).click();
      await page.getByText(SAID[lang].answer).waitFor();
      await take('assistant', { marks: [button(page, talk.accept)] });
    } finally {
      model.close();
    }
  }),
};

const [groups] = [process.argv.slice(2)];
const jobs = (groups.length ? groups : Object.keys(GROUPS)).flatMap((group) =>
  Object.keys(LANGS).map((lang) => async () => {
    try {
      await GROUPS[group](lang);
    } catch (error) {
      process.exitCode = 1;
      console.error(`${group} ${lang}:`, error.message);
    }
  }),
);
// More at a time make each other slow.
await Promise.all(
  [1, 2].map(async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }),
);
const sorted = Object.fromEntries(Object.entries(known).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(list, JSON.stringify(sorted, null, 2) + '\n');
