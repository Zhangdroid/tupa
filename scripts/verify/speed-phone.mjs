// Scrolls the pages of a phone app that hold the most, and measures how long the app needs for each frame.
//
//   node scripts/verify/speed-phone.mjs ios trip                       builds it, on a Mac with Xcode
//   node scripts/verify/speed-phone.mjs android trip emulator-5554     the app is on it, needs Maestro
//
// On iPhone the app scrolls by itself, in a build of its own (packages/app-apple-ui, Measure.swift).
// Android notes every frame anyway. A simulator is as fast as its computer and draws with it, so this
// finds an app that has too much to do, not a phone whose graphics chip has. docs/testing/speed.md
// says how to look at a real one.
import { execFileSync, spawn } from 'node:child_process';
import { globSync, mkdtempSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

/** The most a page may take. */
const MOST = {
  ios: {
    /** Milliseconds in each second in which the screen waited for a frame. Apple calls 10 good. */
    late: 10,
    /** Half of all frames keep the app busy for this long. A screen with 120 a second leaves 8.3. */
    p50: 8.3,
    /** One of a hundred takes longer. A screen with 60 frames a second leaves 16.7. */
    p99: 16,
    /** The longest frame, in milliseconds, in the three seconds after the page has come to rest. One late frame is 33. */
    rest: 35,
  },
  // The same with a finger on the page. The computers of GitHub are faster than most phones, so less is
  // allowed: Trip takes 0.7 and 1.8 there.
  android: { p50: 4, p90: 8 },
};

const [kind, app, device] = process.argv.slice(2);
if (!(kind in MOST) || !app) throw Error('Say ios or android, and an app.');
const run = (command, ...values) =>
  execFileSync(command, values, {
    encoding: 'utf8',
    maxBuffer: 1e9,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

/** What the app writes down about its pages. */
async function saidBy(phone, id) {
  const said = await new Promise((done, fail) => {
    // Swift keeps back what it writes into a pipe, so it gets a terminal.
    const options = ['--console-pty', '--terminate-running-process'];
    const launched = spawn('xcrun', ['simctl', 'launch', ...options, phone, id], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let text = '';
    const limit = setTimeout(() => {
      launched.kill();
      fail(Error(`The app did not finish. It said:\n${text}`));
    }, 5 * 60_000);
    launched.stdout.on('data', (part) => {
      text += part;
      if (!text.includes('MEASURE done')) return;
      clearTimeout(limit);
      // The app ends with it.
      launched.kill();
      done(text);
    });
  });
  return [...said.matchAll(/^MEASURE (\{.*\})/gm)].map(([, one]) => JSON.parse(one));
}

/** Every page with what its frames took. */
async function onIphone() {
  // Another program that needs the processor makes every app look slow.
  if (loadavg()[0] > 6)
    console.log(`This Mac is busy (${loadavg()[0].toFixed(0)}), so do not trust this.`);
  const [project] = globSync(`apps/${app}/ios/*.xcodeproj`);
  if (!project) throw Error(`apps/${app} has no iPhone app.`);
  const scheme = basename(project, '.xcodeproj');
  const folder = mkdtempSync(join(tmpdir(), 'tupa-speed-'));
  run(
    'xcodebuild',
    ...['build', '-quiet', '-project', project, '-scheme', scheme, '-configuration', 'Release'],
    ...['-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', folder],
    ...['ARCHS=arm64', 'CODE_SIGNING_ALLOWED=NO', 'COMPILER_INDEX_STORE_ENABLE=NO'],
    'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) TUPA_MEASURE',
  );
  const built = join(folder, 'Build/Products/Release-iphonesimulator', `${scheme}.app`);
  const id = run(
    '/usr/libexec/PlistBuddy',
    '-c',
    'Print CFBundleIdentifier',
    join(built, 'Info.plist'),
  ).trim();
  // A phone of its own, so that nothing is replaced. A given one stays.
  const phone = device ?? run('xcrun', 'simctl', 'create', 'tupa-speed', 'iPhone 17').trim();
  try {
    run('xcrun', 'simctl', 'bootstatus', phone, '-b');
    run('xcrun', 'simctl', 'install', phone, built);
    // What a new phone does after its start is not the app.
    if (!device) await wait(60_000);
    // Any other program makes it slower, so the better of two counts. A stall at rest does not come
    // every time, so there it is the worse one.
    const [first, second] = [await saidBy(phone, id), await saidBy(phone, id)];
    return first.map((page, at) => {
      const both = Object.keys(MOST.ios).map((key) => [
        key,
        (key === 'rest' ? Math.max : Math.min)(page[key], second[at][key]),
      ]);
      return page.missing || second[at].missing
        ? { page: page.page, missing: true }
        : { ...page, ...Object.fromEntries(both) };
    });
  } finally {
    if (!device) run('xcrun', 'simctl', 'delete', phone);
  }
}

async function onAndroid() {
  if (!device) throw Error('Name the phone, such as emulator-5554.');
  const flow = `apps/${app}/flows/parts/measured.yaml`;
  const adb = (...values) => run('adb', '-s', device, 'shell', ...values);
  const maestro = (...values) =>
    run(process.env.MAESTRO ?? 'maestro', '--device', device, ...values);
  const id = /^appId: (\S+)/m.exec(run('cat', flow))[1];
  // As after a few days of use, when Android has compiled what runs often.
  adb('cmd', 'package', 'compile', '-m', 'speed', '-f', id);
  maestro('test', flow);
  await wait(5000);
  /** What a person can read on the screen. */
  const words = () =>
    new Set(
      [...maestro('hierarchy').matchAll(/"(?:text|accessibilityText)"\s*:\s*"([^"]+)"/g)].map(
        ([, text]) => text,
      ),
    );
  const atFirst = words();
  const [, width, height] = /(\d+)x(\d+)\s*$/.exec(adb('wm', 'size').trim()).map(Number);
  adb('dumpsys', 'gfxinfo', id, 'reset');
  const frames = new Map();
  for (const way of ['down', 'down', 'down', 'up', 'up', 'up', 'down', 'down', 'down']) {
    const [from, to] = [0.75, 0.3].map((share) => String(Math.round(height * share)));
    const x = String(Math.round(width / 2));
    // An emulator without a graphics chip shows about eight frames a second, so a quick swipe is over
    // after two of them, and the page rests in all others.
    adb('input', 'swipe', x, way === 'down' ? from : to, x, way === 'down' ? to : from, '3000');
    // It keeps the last 120 frames of each window.
    for (const [, table] of adb('dumpsys', 'gfxinfo', id, 'framestats').matchAll(
      /---PROFILEDATA---\s*([\s\S]*?)---PROFILEDATA---/g,
    )) {
      const [head, ...rows] = table
        .trim()
        .split('\n')
        .map((row) => row.trim().split(','));
      for (const row of rows) {
        const at = (name) => Number(row[head.indexOf(name)]);
        // Until then it is the app: touches, motions, layout and what it says to draw.
        // Frames without a finger are those of the weather or of a page at rest.
        if (at('Flags') === 0 && at('InputEventId') !== 0)
          frames.set(at('IntendedVsync'), (at('SyncQueued') - at('HandleInputStart')) / 1e6);
      }
    }
  }
  const times = [...frames.values()].toSorted((a, b) => a - b);
  if (times.length < 60) throw Error(`Only ${times.length} frames were drawn.`);
  const atLast = words();
  if ([...atFirst].filter((text) => !atLast.has(text)).length < 3) throw Error('Nothing moved.');
  const share = (part) => times[Math.floor((times.length - 1) * part)];
  return [
    {
      page: basename(dirname(dirname(dirname(flow)))),
      frames: times.length,
      p50: share(0.5),
      p90: share(0.9),
      p99: share(0.99),
    },
  ];
}

const pages = await (kind === 'ios' ? onIphone() : onAndroid());
const problems = pages.length ? [] : ['Nothing was measured.'];
for (const { page, missing, ...values } of pages) {
  if (missing) {
    problems.push(`${page}: nothing on it scrolls`);
    continue;
  }
  console.log(
    `${page}: ${Object.entries(values)
      .map(([key, value]) => `${key} ${value.toFixed(1)}`)
      .join(', ')}`,
  );
  for (const [key, most] of Object.entries(MOST[kind]))
    if (values[key] > most)
      problems.push(`${page}: ${key} is ${values[key].toFixed(1)} ms, at most ${most} is allowed`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Every page keeps up with the screen.');
