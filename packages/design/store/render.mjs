// Makes the pictures of an app for the App Store, the same way for every app:
//
//   node packages/design/store/render.mjs apps/trip/store/pictures.json --captures shots --out store
//
// `captures` holds what the simulator saw, untouched, as `<language>/<name>.png`. A language without
// a capture takes the English one, and says so. The words of each picture are in the JSON file, with
// the main words between asterisks and one entry for each line.
//
// Japanese, Korean and Traditional Chinese use the font of the system. Run it on a Mac.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { findBrowser } from '../../../scripts/verify/browser.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    captures: { type: 'string' },
    out: { type: 'string' },
    language: { type: 'string', multiple: true },
  },
});
if (!positionals[0] || !values.captures || !values.out)
  throw Error('Name the JSON file, --captures and --out.');

const { pictures } = JSON.parse(readFileSync(positionals[0], 'utf8'));
const languages = values.language ?? Object.keys(pictures[0].words);
const here = dirname(fileURLToPath(import.meta.url));

/** App Store Connect takes this size for every large iPhone and scales it down for the others. */
const page = { width: 440, height: 956 };
const scale = 3;

const escape = (text) => text.replace(/[&<>"]/g, (sign) => `&#${sign.codePointAt(0)};`);
const line = (text) => `<span>${escape(text).replace(/\*(.+?)\*/g, '<strong>$1</strong>')}</span>`;

/** Joints of one wall behind all pictures. A few are missing, as in the ground of a page. */
function joints(index) {
  const [row, brick] = [24, 88];
  let path = '';
  for (let y = 0; y < 3; y++)
    for (let x = -1; x <= Math.ceil(((index + 1) * page.width) / brick); x++) {
      const left = x * brick + (y % 2 ? brick / 2 : 0) - index * page.width;
      if (left < -brick || left > page.width) continue;
      const seed = ((x + 1) * 7 + y * 11) % 10;
      if (seed > 1) path += `M${left} ${y * row}v${row}`;
      if (seed > 3) path += `M${left} ${(y + 1) * row}h${brick}`;
    }
  return path;
}

const html = (words, language, image, index, fit) => `<!doctype html>
<html lang="${language}">
  <meta charset="utf-8" />
  <link rel="stylesheet" href="${pathToFileURL(join(here, 'page.css'))}" />
  <h1 style="--fit: ${fit}">${words.map(line).join('')}</h1>
  ${index ? '' : '<div class="t-ground" style="--t-light-at: 50%"><i></i></div>'}
  <svg class="wall" viewBox="0 0 440 72">
    <path d="${joints(index)}" /><line x2="440" y1="0.6" y2="0.6" />
  </svg>
  <div class="phone"><img src="${pathToFileURL(image)}" alt="" /></div>
</html>`;

const executablePath = findBrowser();
if (!executablePath) throw Error('Install Chrome, or set TUPA_BROWSER to its path.');
const browser = await chromium.launch({ executablePath });
const tab = await browser.newPage({ viewport: page, deviceScaleFactor: scale });
try {
  for (const language of languages) {
    const folder = resolve(values.out, language);
    mkdirSync(folder, { recursive: true });
    const file = join(folder, 'page.html');
    const open = async (...parts) => {
      writeFileSync(file, html(...parts));
      await tab.goto(String(pathToFileURL(file)));
      await tab.evaluate(async () => {
        await document.fonts.ready;
        await document.querySelector('img').decode();
      });
    };
    const captures = pictures.map(({ name }) => {
      const own = resolve(values.captures, language, `${name}.png`);
      if (existsSync(own)) return own;
      console.warn(`${language}/${name}: no capture, took the English one`);
      return resolve(values.captures, 'en', `${name}.png`);
    });
    // All words of a language have one size. The longest line sets it, so nothing is cut.
    let fit = 1;
    for (const [index, { words }] of pictures.entries()) {
      await open(words[language], language, captures[index], index, 1);
      const room = await tab.evaluate(() => {
        const title = document.querySelector('h1');
        return title.clientWidth / Math.max(...[...title.children].map((part) => part.scrollWidth));
      });
      fit = Math.min(fit, room);
    }
    for (const [index, { name, words }] of pictures.entries()) {
      await open(words[language], language, captures[index], index, fit);
      // The store takes no transparency, so these are JPEG files.
      const path = join(folder, `${String(index + 1).padStart(2, '0')}-${name}.jpg`);
      await tab.screenshot({ path, type: 'jpeg', quality: 95 });
      console.log(path);
    }
    rmSync(file);
  }
} finally {
  await browser.close();
}
