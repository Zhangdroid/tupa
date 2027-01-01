// Plays the flows of the apps on a phone that a computer draws: the iPhone simulator or the Android
// emulator. The phone runs already and the app is on it. Needs Maestro and Java 17 or later.
//
//   node scripts/verify/phone-flows.mjs ios <udid> /tmp/phone [trip | trip/new-trip …] [--shard 1/2] [--minutes 75]
//   node scripts/verify/phone-flows.mjs android emulator-5554 /tmp/phone
//   node scripts/verify/phone-flows.mjs screens ios <udid> /tmp/screens
//   node scripts/verify/phone-flows.mjs films /tmp/phone /tmp/films
//
// It leaves the recording and the steps of each flow. The last line turns them into what film.mjs and
// report.mjs --films read. It needs ffmpeg and can run on another computer. A flow that fails is
// played once more, because these computers are slow and share their processor.
// Flows with the tag `server` or `web` are for the browser, `no-ios` and `no-android` name an app that
// cannot do it yet: docs/testing/flows.md.
// `screens` takes a picture of every screen, in light and dark, for report.mjs --screens.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { parseAllDocuments, stringify } from 'yaml';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    shard: { type: 'string', default: '1/1' },
    // Nothing new begins after that, so that the films are kept before the computer is taken away.
    minutes: { type: 'string', default: 'Infinity' },
  },
});
const pictures = positionals[0] === 'screens';
const [kind, ...rest] = pictures ? positionals.slice(1) : positionals;
const names = { ios: 'iOS', android: 'Android' };

/** Its first document says what the flow is called and who can play it. */
const flows = () =>
  globSync('apps/*/flows/*.yaml')
    .toSorted()
    .map((path) => {
      const [, app, , file] = path.split(/[/\\]/);
      const { appId, name, tags = [] } = parseAllDocuments(readFileSync(path, 'utf8'))[0].toJS();
      return { id: `${app}/${file.slice(0, -5)}`, path, appId, name, tags };
    })
    .filter(({ tags }) => !tags.some((tag) => ['server', 'web', `no-${kind}`].includes(tag)));

/** What a program started may outlive it and keep its output open, so nothing waits for that. */
const end = (child) => new Promise((done) => child.once('exit', done));

/** It was told to stop. If it hangs, it is made to. */
async function stopped(child, ended) {
  const force = setTimeout(() => child.kill('SIGKILL'), 60_000);
  await ended;
  clearTimeout(force);
}

/** Records until it is told to stop. An answer says when the first picture was taken. */
async function record(device, to) {
  if (kind === 'ios') {
    const child = spawn(
      'xcrun',
      ['simctl', 'io', device, 'recordVideo', '--codec', 'h264', '--force', to],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    const ended = end(child);
    await new Promise((done) => {
      child.stderr.on('data', (text) => `${text}`.includes('Recording started') && done());
      void ended.then(done);
    });
    return {
      start: Date.now(),
      stop: async () => {
        child.kill('SIGINT');
        await stopped(child, ended);
        if (!existsSync(to)) return console.log('There is no film.');
        // The simulator writes 100 MB a minute, which takes longer to send than to play.
        const small = `${to}.small.mp4`;
        const { status } = spawnSync(
          'avconvert',
          ['--source', to, '--output', small, '--preset', 'Preset1280x720', '--replace'],
          { stdio: ['ignore', 'ignore', 'inherit'], timeout: 6 * 60_000 },
        );
        if (status === 0) renameSync(small, to);
        else for (const part of globSync(`${small}*`)) rmSync(part, { force: true });
        const size = Math.round(statSync(to).size / 1e6);
        console.log(`The film has ${size} MB.`);
        // One such film would keep all others from being sent in time.
        if (size > 1500) rmSync(to);
      },
    };
  }
  const adb = (...args) => execFileSync('adb', ['-s', device, ...args], { encoding: 'utf8' });
  const onPhone = '/sdcard/tupa-flow.mp4';
  adb('shell', 'rm', '-f', onPhone);
  // Without a limit it would end after three minutes.
  const child = spawn(
    'adb',
    ['-s', device, 'shell', 'screenrecord', '--time-limit', '0', '--bit-rate', '6M', onPhone],
    { stdio: 'ignore' },
  );
  const ended = end(child);
  await wait(700);
  return {
    start: Date.now(),
    stop: async () => {
      try {
        adb('shell', 'pkill', '-INT', 'screenrecord');
      } catch {
        // It has ended by itself, for example because the phone has no room left.
      }
      await stopped(child, ended);
      try {
        execFileSync('adb', ['-s', device, 'pull', onPhone, to], { stdio: 'ignore' });
      } catch {
        console.log('The phone is gone, and the recording with it.');
      }
    },
  };
}

/** Files that Maestro left, the newest last. */
const left = (debug, pattern) =>
  globSync(`${debug}/**/${pattern}`).toSorted((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);

/** Every command with the time it took. */
function commands(debug) {
  const file = left(debug, 'commands*.json').at(-1);
  return file ? JSON.parse(readFileSync(file, 'utf8')) : [];
}

/** The words on the screen when a flow failed, so that the log alone often says why. */
function shown(debug) {
  const file = left(debug, 'screen-hierarchy/*.json').at(-1);
  if (!file) return 'nothing that Maestro noted.';
  const words = [];
  JSON.parse(readFileSync(file, 'utf8'), (key, value) => {
    if (/^(text|accessibilityText|hintText)$/.test(key) && value && words.at(-1) !== value)
      words.push(value);
    return value;
  });
  return words.map((word) => JSON.stringify(word)).join(' ');
}

/** What a phone does that no longer answers: its picture, who uses its processor, and its last words. */
function noteState(device, folder) {
  const ask = (...args) =>
    spawnSync('adb', ['-s', device, ...args], { timeout: 30_000, maxBuffer: 1e8 }).stdout ?? '';
  writeFileSync(join(folder, 'stuck.png'), ask('exec-out', 'screencap', '-p'));
  const busy = `${ask('shell', 'top', '-b', '-n', '1', '-m', '12')}`;
  writeFileSync(join(folder, 'stuck.txt'), `${busy}\n${ask('logcat', '-d', '-t', '3000')}`);
  console.log(busy);
}

/** An emulator can fall over. Whoever names a script in START_PHONE gets it back. */
function awake(device) {
  if (kind !== 'android' || !process.env.START_PHONE) return;
  try {
    execFileSync('adb', ['-s', device, 'shell', 'true'], { stdio: 'ignore', timeout: 20_000 });
  } catch {
    execFileSync('bash', [process.env.START_PHONE], { stdio: 'inherit' });
  }
}

/**
 * What is found at the bottom of an iPhone may still lie under the row of days, which would get the tap,
 * and what is found at the top under the clock, where a tap goes back to the top. So the page moves on
 * a little, but only if it moved at all: what was in view already would leave it. A finger that pulls down
 * a page at its very top closes that page, so on the way up the page first leaves its top.
 */
function reach(step) {
  const { centerElement: _, ...rest } = step.scrollUntilVisible;
  const { element, direction = 'DOWN' } = rest;
  const swipe = (from, to) => ({
    swipe: { start: `50%,${from}%`, end: `50%,${to}%`, duration: 1000 },
  });
  // The swipes of Maestro go on by themselves for two thirds of the screen, so what it looks for may
  // come to rest under the bar at the top. These stop with the finger, and move a third. They begin in
  // the middle, above the keyboard.
  const down = [
    { repeat: { times: 60, while: { notVisible: element }, commands: [swipe(50, 15)] } },
    swipe(50, 22),
    // What only appeared late may have been near the top already, and has now left it.
    { runFlow: { when: { notVisible: element }, commands: [swipe(22, 50)] } },
    { scrollUntilVisible: rest },
  ];
  const up = [step, swipe(50, 40), swipe(40, 68)];
  const commands = { DOWN: down, UP: up }[direction] ?? [step];
  return { runFlow: { when: { notVisible: element }, commands } };
}

/** The simulated phones on GitHub are slow, so they get more time to scroll and less to stand still. */
function patient(step) {
  if (Array.isArray(step))
    return step.map((one) =>
      kind === 'ios' && one.scrollUntilVisible ? reach(patient(one)) : patient(one),
    );
  if (step === null || typeof step !== 'object') return step;
  return Object.fromEntries(
    Object.entries(step).map(([key, value]) => [
      key,
      key === 'scrollUntilVisible'
        ? { timeout: 420_000, waitToSettleTimeoutMs: 500, ...value }
        : patient(value),
    ]),
  );
}

/**
 * The photo library of a new iPhone takes minutes to open on a slow computer, longer than Maestro
 * waits. So the photo comes before the first flow, and the library gets ready while others play.
 * With more than one the flows bring their own, since each looks for the newest.
 */
const library = new Set();
const inLibrary = (from, file, media) =>
  Boolean(media?.files.every((one) => library.has(resolve(from, dirname(file), one))));
function fillLibrary(device, chosen) {
  const wanted = new Set(
    chosen.flatMap(({ path }) =>
      parseAllDocuments(readFileSync(path, 'utf8'))[1]
        .toJS()
        .flatMap(({ addMedia }) => addMedia?.files ?? [])
        .map((one) => resolve(dirname(path), one)),
    ),
  );
  if (wanted.size !== 1) return;
  const [photo] = wanted;
  const { status, error } = spawnSync('xcrun', ['simctl', 'addmedia', device, photo], {
    stdio: 'inherit',
    timeout: 10 * 60_000,
  });
  if (status === 0) library.add(photo);
  else console.log(`The library did not take the photo: ${error?.message ?? status}`);
}

/** The flows of an app as the phone gets them. They name each other, so all of them move. */
function prepared(path, device) {
  const from = dirname(path);
  const to = mkdtempSync(join(tmpdir(), 'flows-'));
  cpSync(from, to, { recursive: true });
  for (const file of globSync('**/*.yaml', { cwd: to })) {
    const [head, steps] = parseAllDocuments(readFileSync(join(to, file), 'utf8'));
    const moved = patient(steps.toJS());
    // A button that takes something back would be gone before it is found. Android has a setting for it.
    for (const { launchApp } of kind === 'ios' ? moved : [])
      if (launchApp) launchApp.arguments = { TupaNoticeSeconds: 600 };
    // The iPhone has them already.
    for (const step of moved.filter(({ addMedia }) => inLibrary(from, file, addMedia)))
      moved.splice(moved.indexOf(step), 1);
    // Files at hand stay where they are.
    for (const { addMedia } of moved)
      if (addMedia)
        addMedia.files = addMedia.files.map((media) => resolve(from, dirname(file), media));
    // Maestro refuses the photos that an iPhone takes, the simulator does not. They are there from the start.
    for (const step of kind === 'ios' ? [...moved] : []) {
      const photos = step.addMedia?.files.filter((media) => /\.heic$/i.test(media)) ?? [];
      if (!photos.length) continue;
      execFileSync('xcrun', ['simctl', 'addmedia', device, ...photos]);
      step.addMedia.files = step.addMedia.files.filter((media) => !photos.includes(media));
      if (!step.addMedia.files.length) moved.splice(moved.indexOf(step), 1);
    }
    // Maestro knows no references inside a file.
    writeFileSync(
      join(to, file),
      `${head.toString()}---\n${stringify(moved, { aliasDuplicateObjects: false })}`,
    );
  }
  return join(to, basename(path));
}

async function play({ id, path, name }, device, output, minutes = 26) {
  awake(device);
  const folder = join(output, id.replace('/', '-'));
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const { start, stop } = await record(device, join(folder, 'raw.mp4'));
  const debug = join(folder, 'debug');
  const maestro = spawn(
    process.env.MAESTRO ?? 'maestro',
    ['--device', device, 'test', '--test-output-dir', debug, prepared(path, device)],
    {
      // Where it leaves the pictures that a flow asks for.
      cwd: folder,
      env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      // The command only starts Java. As a group, both can be stopped.
      detached: true,
    },
  );
  let said = '';
  const began = Date.now();
  const heard = [];
  for (const stream of [maestro.stdout, maestro.stderr])
    stream.on('data', (text) => {
      said += text;
      heard.push(`${Math.round((Date.now() - began) / 1000)} s ${text}`);
    });
  // The film of a flow that takes too long is too large to keep, so these say what it stood before.
  let looks = 0;
  const look = () => {
    if (kind !== 'ios' || Date.now() - began < 10 * 60_000) return;
    const to = join(folder, `slow-${String(++looks).padStart(2, '0')}.jpg`);
    const shot = ['simctl', 'io', device, 'screenshot', '--type=jpeg', to];
    spawn('xcrun', shot, { stdio: 'ignore', timeout: 55_000 }).on('error', () => {});
  };
  const looking = setInterval(look, 60_000);
  const limit = setTimeout(() => {
    said += `\nIt took more than ${minutes} minutes.`;
    console.log(`Where the time went:\n${heard.slice(-60).join('')}`);
    if (kind === 'android') noteState(device, folder);
    try {
      process.kill(-maestro.pid, 'SIGKILL');
    } catch {
      // It is ending by itself just now. A Mac refuses to stop what has already ended.
    }
    // Its helper on the phone has to go as well, or the next flow finds it busy. Maestro brings a new one.
    if (kind === 'android')
      for (const helper of ['dev.mobile.maestro.test', 'dev.mobile.maestro'])
        spawnSync('adb', ['-s', device, 'uninstall', helper], { timeout: 30_000 });
  }, minutes * 60_000);
  const code = await end(maestro);
  clearTimeout(limit);
  clearInterval(looking);
  await wait(800);
  await stop();
  const passed = code === 0;
  writeFileSync(join(folder, 'maestro.txt'), said);
  writeFileSync(
    join(folder, 'flow.json'),
    JSON.stringify({ id, name, platform: names[kind], start, passed }),
  );
  console.log(`${passed ? '✓' : '✗'} ${id}: ${name}`);
  if (!passed) {
    console.log(said.trim().split('\n').slice(-12).join('\n'));
    console.log(`  The phone showed: ${shown(debug)}`);
  }
  return passed;
}

/** The commands as Maestro noted them become the steps of a film. */
function film(from, to) {
  const { id, name, platform, start, passed } = JSON.parse(
    readFileSync(join(from, 'flow.json'), 'utf8'),
  );
  const noted = commands(join(from, 'debug'));
  const steps = [];
  for (const { command: one, metadata } of noted) {
    const [command, value] = Object.entries(one)[0];
    const { status, timestamp, duration = 0, error } = metadata;
    // A group only holds others, which are in the list too.
    if (
      status === 'SKIPPED' ||
      !timestamp ||
      /^(defineVariables|applyConfiguration|runFlow|repeat)Command$/.test(command)
    )
      continue;
    const step = {
      command: command.replace(/Command$/, ''),
      from: timestamp,
      to: timestamp + duration,
    };
    const before = steps.findLast(({ label }) => label)?.label;
    if (value?.label && value.label !== before) step.label = value.label;
    if (status !== 'COMPLETED') step.error = error?.message ?? 'It did not happen.';
    steps.push(step);
  }
  if (!steps.length) return console.log(`${id} has no steps.`);
  const pictures = join(to, 'frames');
  mkdirSync(pictures, { recursive: true });
  const fps = 20;
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-i', join(from, 'raw.mp4')],
    ...['-vf', `fps=${fps},scale=758:-2`, '-q:v', '3', join(pictures, '%05d.jpg')],
  ]);
  const all = readdirSync(pictures)
    .toSorted()
    .map((file, index) => ({ file: `frames/${file}`, at: start + (index / fps) * 1000 }))
    // What the phone showed before belongs to the flow before.
    .filter(({ at }) => at >= steps[0].from + 1000);
  // The film shows no step for more than 3.2 seconds, but a slow Mac takes minutes for one. All of
  // those pictures would fill the disk.
  const most = 96;
  const frames = steps.flatMap(({ from: began }, at) => {
    const until = steps[at + 1]?.from ?? Infinity;
    const inside = all.filter((frame) => frame.at < until && (!at || frame.at >= began));
    const gap = inside.length / most;
    if (gap <= 1) return inside;
    // The last one is what the step led to.
    return Array.from({ length: most }, (_, i) => inside[Math.ceil((i + 1) * gap) - 1]);
  });
  const kept = new Set(frames.map(({ file }) => file));
  for (const file of readdirSync(pictures))
    if (!kept.has(`frames/${file}`)) rmSync(join(pictures, file));
  const problems = passed ? [] : [steps.find(({ error }) => error)?.error ?? 'It did not end.'];
  writeFileSync(
    join(to, 'report.json'),
    JSON.stringify({ id, name, platform, steps, frames, problems }),
  );
}

/** The colors of the phone, and a clock and a battery that are the same in every picture. */
function dress(device, scheme) {
  const dark = scheme === 'dark';
  if (kind === 'ios') {
    const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { stdio: 'inherit' });
    simctl('ui', device, 'appearance', scheme);
    // Clouds that drift would not show in a picture, and make every step take most of a minute.
    const still = ['com.apple.Accessibility', 'ReduceMotionEnabled', '-bool', 'true'];
    simctl('spawn', device, 'defaults', 'write', ...still);
    simctl(
      ...['status_bar', device, 'override', '--time', '9:41', '--dataNetwork', 'wifi'],
      ...['--wifiBars', '3', '--batteryState', 'charged', '--batteryLevel', '100'],
    );
    return;
  }
  const shell = (...args) =>
    execFileSync('adb', ['-s', device, 'shell', ...args], { stdio: 'inherit' });
  shell('cmd', 'uimode', 'night', dark ? 'yes' : 'no');
  shell('settings', 'put', 'global', 'sysui_demo_allowed', '1');
  const show = (...extras) =>
    shell('am', 'broadcast', '-a', 'com.android.systemui.demo', '-e', 'command', ...extras);
  show('enter');
  show('clock', '-e', 'hhmm', '0941');
  show('battery', '-e', 'level', '100', '-e', 'plugged', 'false');
  show('network', '-e', 'wifi', 'show', '-e', 'level', '4', '-e', 'fully', 'true');
  show('notifications', '-e', 'visible', 'false');
}

/** Goes through an app once in each color. Pictures of half an app would replace those of all of it. */
async function takePictures(device, to) {
  const taken = [];
  for (const path of globSync('apps/*/flows/parts/screens.yaml').toSorted()) {
    const app = path.split(/[/\\]/)[1];
    const screens = parseAllDocuments(readFileSync(path, 'utf8'))[1]
      .toJS()
      .flatMap(({ takeScreenshot }) => takeScreenshot ?? []);
    for (const scheme of ['light', 'dark']) {
      const flow = { id: `${app}/screens-${scheme}`, path, name: `Every screen, ${scheme}` };
      const folder = join(to, flow.id.replace('/', '-'));
      const tour = async () => {
        awake(device);
        dress(device, scheme);
        return play(flow, device, to, 40);
      };
      if (!(await tour()) && !(await tour())) return false;
      for (const screen of screens) {
        const [file] = globSync(`${folder}/**/${screen}.png`);
        if (!file) throw Error(`There is no picture of “${screen}”.`);
        const shown = { file: relative(to, file), screen: `${app}: ${screen} (en-US)` };
        taken.push({ ...shown, size: 'phone', scheme, platform: names[kind] });
      }
    }
  }
  writeFileSync(join(to, 'pictures.json'), JSON.stringify(taken));
  console.log(`${taken.length} pictures.`);
  return true;
}

if (pictures) {
  const [device, to] = rest;
  if (!(kind in names) || !to) throw Error('Say screens, ios or android, the phone and a folder.');
  mkdirSync(to, { recursive: true });
  if (!(await takePictures(device, resolve(to)))) process.exitCode = 1;
} else if (kind === 'films') {
  const [from, to] = rest.map((path) => resolve(path));
  for (const folder of readdirSync(from))
    if (existsSync(join(from, folder, 'flow.json')) && existsSync(join(from, folder, 'raw.mp4')))
      film(join(from, folder), join(to, folder));
} else {
  if (!(kind in names) || rest.length < 2)
    throw Error('Say ios or android, the phone and a folder.');
  const [device, to, ...only] = rest;
  const [number, of] = values.shard.split('/').map(Number);
  const asked = flows().filter(
    ({ id }) => !only.length || only.includes(id) || only.includes(id.split('/')[0]),
  );
  if (!asked.length) throw Error('No such flow.');
  const chosen = asked.filter((_, index) => index % of === number - 1);
  // When the time may not be enough for all, each day begins further on, or the last would never play.
  if (chosen.length && values.minutes !== 'Infinity')
    chosen.push(...chosen.splice(0, (Math.floor(Date.now() / 86_400_000) * 5) % chosen.length));
  if (!chosen.length) {
    console.log('The other phones play them all.');
    process.exit();
  }
  const until = Date.now() + Number(values.minutes) * 60_000;
  if (kind === 'ios') fillLibrary(device, chosen);
  const inTime = () => Date.now() < until;
  const failed = [];
  for (const flow of chosen) {
    if (!inTime()) console.log(`${flow.id} was not played, the time is up.`);
    if (!inTime() || !(await play(flow, device, resolve(to)))) failed.push(flow);
  }
  // Every flow has had its turn before one gets another.
  for (const flow of [...failed]) {
    if (!inTime()) break;
    console.log(`Once more: ${flow.id}`);
    // The film of the first time often says more than the second.
    const folder = join(resolve(to), flow.id.replace('/', '-'));
    const first = `${folder}-first`;
    rmSync(first, { recursive: true, force: true });
    if (existsSync(folder)) renameSync(folder, first);
    rmSync(join(first, 'flow.json'), { force: true });
    if (await play(flow, device, resolve(to))) failed.splice(failed.indexOf(flow), 1);
  }
  console.log(`\n${chosen.length - failed.length} of ${chosen.length} flows passed.`);
  process.exitCode = failed.length ? 1 : 0;
}
