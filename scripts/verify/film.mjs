// Turns the recording of a flow into a short film for the person who accepts the feature: the screen
// on the left, what happens in words on the right, long waits sped up. Needs ffmpeg.
//
//   node scripts/verify/film.mjs /tmp/films/trip-new-trip [--words zh.json]
//
// The folder holds report.json, written by flows.mjs, and its frames. --words translates the labels.
// Next to film.mp4 it writes sheet.jpg, the end of every step in one picture, for an agent to read,
// screen.mp4, the screen alone, for a page that has the words itself, and film.json, when each step
// begins in both.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { findBrowser } from './browser.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { words: { type: 'string' } },
});
const folder = resolve(positionals[0]);
const { name, platform, steps, frames, problems } = JSON.parse(
  readFileSync(join(folder, 'report.json'), 'utf8'),
);
const words = values.words ? JSON.parse(readFileSync(values.words, 'utf8')) : {};
const say = (text) => words[text] ?? text;

// A step without a label, such as typing, belongs to the one before.
const parts = [];
for (const step of steps)
  if (step.label || !parts.length) parts.push({ ...step, label: step.label ?? step.command });
  else Object.assign(parts.at(-1), { to: step.to, error: parts.at(-1).error ?? step.error });

/** How long a step takes in the film. Long enough to read it, never longer than 3.2 s. */
const lengthOf = ({ from, to, error }) =>
  error ? 4000 : Math.min(3200, Math.max(1500, (to - from) / 2));

const width = 1280;
const height = 900;
const screen = { x: 70, y: 40, width: 379, height: 820 };
const font = readFileSync('packages/shared/design/fonts/tupa-rounded-common.woff2', 'base64');
const latin = readFileSync('packages/shared/design/fonts/tupa-rounded-latin.woff2', 'base64');
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const page = (now) => `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Latin; src: url(data:font/woff2;base64,${latin}) }
@font-face { font-family: Common; src: url(data:font/woff2;base64,${font}) }
* { box-sizing: border-box; margin: 0 }
body { width: ${width}px; height: ${height}px; background: #eceee9; color: #14211d;
  font: 20px/1.4 Latin, Common; padding: 56px 64px 0 540px; font-weight: 500 }
small { font-size: 16px; opacity: .6 }
h1 { font-size: 34px; line-height: 1.2; margin: 4px 0 26px; font-weight: 700 }
li { list-style: none; display: flex; gap: 14px; padding: 7px 16px; border-radius: 14px; opacity: .42 }
body { display: flex; flex-direction: column }
/* A long flow moves along with the step. */
ol { padding: 0; margin: 0 0 40px -16px; overflow: hidden }
li.done { opacity: .72 } li.now { opacity: 1; background: #fff; font-weight: 700 }
li b { width: 20px } li.bad { background: #ffe3dc; color: #a22a10 }
li p { font-size: 16px; font-weight: 500 }
</style><small>${escape(platform)}</small><h1>${escape(say(name))}</h1><ol>${parts
  .map(
    ({ label, error }, at) =>
      `<li class="${at < now ? 'done' : at === now ? 'now' : ''} ${error && at === now ? 'bad' : ''}"><b>${at < now || (at === now && !error) ? '✓' : at === now ? '✗' : ''}</b><div>${escape(say(label))}${error && at === now ? `<p>${escape(error)}</p>` : ''}</div></li>`,
  )
  .join('')}</ol>`;

const browser = await chromium.launch({ executablePath: findBrowser() });
const tab = await browser.newPage({ viewport: { width, height } });
for (const at of parts.keys()) {
  await tab.setContent(page(at));
  await tab.evaluate(() => document.fonts.ready);
  await tab.evaluate(() => document.querySelector('.now').scrollIntoView({ block: 'center' }));
  await tab.screenshot({ path: join(folder, `words-${at}.png`) });
}
await browser.close();

const list = (entries) =>
  [...entries, { ...entries.at(-1), seconds: 0.04 }]
    .map(({ file, seconds }) => `file '${file}'\nduration ${seconds.toFixed(4)}`)
    .join('\n');
const pictures = [];
const texts = [];
const ends = [];
for (const [at, part] of parts.entries()) {
  const from = at ? part.from : -Infinity;
  const to = parts[at + 1]?.from ?? Infinity;
  const inside = frames.filter((frame) => frame.at >= from && frame.at < to);
  // Nothing moved, so the screen stays as it was.
  const before = frames.findLast((frame) => frame.at < from);
  const shown = inside.length ? inside : before ? [before] : frames.slice(0, 1);
  const began = at && before ? part.from : shown[0].at;
  // A step can end in the millisecond in which it began. It still needs a length to be stretched.
  const real = shown.map((frame, i) =>
    Math.max(1, (shown[i + 1]?.at ?? Math.max(part.to, frame.at + 40)) - (i ? frame.at : began)),
  );
  const speed = lengthOf(part) / real.reduce((sum, time) => sum + time, 0);
  for (const [i, { file }] of shown.entries())
    pictures.push({ file, seconds: (real[i] * speed) / 1000 });
  texts.push({ file: `words-${at}.png`, seconds: lengthOf(part) / 1000 });
  ends.push({ file: shown.at(-1).file, seconds: 1 });
}
// The result stays for a moment.
pictures.at(-1).seconds += 1.5;
texts.at(-1).seconds += 1.5;
writeFileSync(join(folder, 'pictures.txt'), list(pictures));
writeFileSync(join(folder, 'texts.txt'), list(texts));
writeFileSync(join(folder, 'ends.txt'), list(ends).split('\n').slice(0, -2).join('\n'));

let begins = 0;
const times = parts.map((part) => {
  const at = begins;
  begins += lengthOf(part) / 1000;
  return { label: part.label, at, ...(part.error && { error: part.error }) };
});
writeFileSync(join(folder, 'film.json'), JSON.stringify(times));

const ffmpeg = (...args) =>
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: folder, stdio: 'inherit' });
const read = (file) => ['-f', 'concat', '-safe', '0', '-i', file];
const video = [
  ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21'],
  ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart'],
];
ffmpeg(...read('pictures.txt'), '-vf', "fps=30,scale='trunc(iw/2)*2':-2", ...video, 'screen.mp4');
ffmpeg(
  ...read('texts.txt'),
  ...read('pictures.txt'),
  '-filter_complex',
  `[0]fps=30[words];[1]fps=30,scale=${screen.width}:${screen.height}[screen];[words][screen]overlay=${screen.x}:${screen.y}:shortest=1,format=yuv420p`,
  ...video,
  'film.mp4',
);
const columns = Math.min(6, ends.length);
ffmpeg(
  ...read('ends.txt'),
  ...['-vf', `scale=320:-2,tile=${columns}x${Math.ceil(ends.length / columns)}:padding=8`],
  ...['-frames:v', '1', 'sheet.jpg'],
);
console.log(
  `${join(folder, 'film.mp4')}${problems.length ? `, with ${problems.length} problems` : ''}`,
);
