// Draws the covers of the sample books, so that no publisher has to be asked. Run it after a change:
//
//   node apps/book/shared/covers.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { findBrowser } from '../../../scripts/verify/browser.mjs';

const here = (path) => new URL(path, import.meta.url);
const circle = (x, y, r, fill, more = '') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const path = (d, fill, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d, stroke, width) => path(d, 'none', `stroke="${stroke}" stroke-width="${width}"`);
const times = (count, draw) => Array.from({ length: count }, (_, i) => draw(i)).join('');

/** 400 by 600. `at` is where the title begins, from the top. */
const covers = {
  analects: {
    ...{ paper: '#e4dcc8', ink: '#2a2018', at: 60 },
    art: [
      // Bamboo slips, tied together with two cords.
      times(9, (i) =>
        path(`M${26 + i * 39} ${250 + (i % 3) * 5}h33v300h-33z`, i % 2 ? '#a9834a' : '#b8935a'),
      ),
      times(9, (i) =>
        times(6, (n) =>
          path(
            `M${38 + i * 39} ${326 + (i % 3) * 5 + n * 25 - ((i * n) % 3)}h${7 + ((i + n) % 3) * 2}v12h-${7 + ((i + n) % 3) * 2}z`,
            '#4a341b',
          ),
        ),
      ),
      line('M10 300Q200 312 390 300', '#8d2f27', 7),
      line('M10 498Q200 510 390 498', '#8d2f27', 7),
    ],
  },
  essays: {
    ...{ paper: '#7c2f2a', ink: '#f4e6cb', at: 60 },
    art: [
      // An inkstone, a brush, and what it wrote.
      path('M70 250h260v250H70z', '#f4e6cb'),
      times(6, (i) =>
        times(7 - (i % 3), (n) =>
          path(
            `M${292 - i * 40} ${276 + n * 29}h${15 + ((i + n) % 3) * 3}v17h-${15 + ((i + n) % 3) * 3}z`,
            '#2b1d18',
          ),
        ),
      ),
      path('M88 440h34v34H88z', '#b8382f'),
      line('M348 214 236 566', '#c9975a', 12),
      path('M242 536 230 532Q214 566 212 596 236 578 246 548Z', '#1c1512'),
    ],
  },
  dreams: {
    ...{ paper: '#20364a', ink: '#f1ead8', at: 50 },
    art: [
      circle(268, 262, 74, '#f1ead8'),
      line('M-10 600Q90 470 150 420T300 300', '#0f1d2a', 12),
      line('M120 446Q190 440 262 392', '#0f1d2a', 7),
      times(13, (i) =>
        path(
          'M0 0Q26 -16 58 0Q26 16 0 0Z',
          i % 3 ? '#3f6b5c' : '#5b8a72',
          `transform="translate(${70 + i * 19} ${512 - i * 17}) rotate(${i % 2 ? -64 + i * 3 : 24 + i * 5})"`,
        ),
      ),
      path('M0 548Q200 508 400 556V600H0Z', '#152736'),
    ],
  },
  tang: {
    ...{ paper: '#d9e4dc', ink: '#1f3a3a', at: 44 },
    art: [
      circle(292, 236, 44, '#e9804d'),
      path('M-10 430 70 300 118 356 190 248 270 384 318 334 410 440V600H-10Z', '#7ba39b'),
      path('M-10 490 90 392 176 462 262 396 410 500V600H-10Z', '#3f716c'),
      path('M0 520H400V600H0Z', '#1f4b4c'),
      times(5, (i) => line(`M${30 + i * 70} ${540 + (i % 2) * 22}h52`, '#7ba39b', 3)),
      path('M196 528Q230 546 268 528L258 540H206Z', '#f3ecd8'),
      line('M232 530V484', '#f3ecd8', 3),
      ...[
        [84, 226],
        [112, 212],
        [138, 230],
      ].map(([x, y]) =>
        line(
          `M${x - 9} ${y - 4}Q${x - 3} ${y - 7} ${x} ${y}Q${x + 3} ${y - 7} ${x + 9} ${y - 4}`,
          '#1f3a3a',
          3,
        ),
      ),
    ],
  },
  songs: {
    ...{ paper: '#2d2350', ink: '#f2dfe6', at: 48 },
    art: [
      // The orchids by the river that he sings of.
      times(5, (i) =>
        line(
          `M-20 ${470 + i * 30}${times(6, () => 'q38 -26 76 0')}`,
          i % 2 ? '#6457a6' : '#4a3d86',
          8,
        ),
      ),
      ...[-62, -34, -10, 16, 44, 68].map((turn) =>
        path(
          'M200 560Q186 420 200 236 214 420 200 560Z',
          '#5fa08a',
          `transform="rotate(${turn} 200 560)"`,
        ),
      ),
      ...[
        [200, 262],
        [120, 330],
        [288, 338],
      ].map(([x, y]) =>
        [
          times(5, (i) =>
            path(
              `M${x} ${y}Q${x - 18} ${y - 26} ${x} ${y - 54} ${x + 18} ${y - 26} ${x} ${y}Z`,
              i % 2 ? '#e58fb0' : '#f2b8cc',
              `transform="rotate(${i * 72} ${x} ${y})"`,
            ),
          ),
          circle(x, y, 7, '#f6d26b'),
        ].join(''),
      ),
    ],
  },
  whale: {
    ...{ paper: '#c8d8dc', ink: '#142c3f', at: 40 },
    art: [
      path(
        'M196 470Q190 380 176 338 110 340 62 262 140 262 200 312 260 262 338 262 290 340 224 338 212 380 210 470Z',
        '#142c3f',
      ),
      times(4, (i) =>
        path(
          `M-20 ${430 + i * 44}${times(6, () => 'q40 -34 80 0')}V600H-20Z`,
          ['#5b8c9c', '#3d6e82', '#255066', '#142c3f'][i],
        ),
      ),
    ],
  },
  alice: {
    ...{ paper: '#f4eee0', ink: '#1d1d2b', at: 40 },
    art: [
      ...times(7, (i) => {
        const [y, size] = [396 + i * 8, 1 - i * 0.14];
        return `<ellipse cx="200" cy="${y}" rx="${184 * size}" ry="${150 * size}" fill="${i % 2 ? '#f4eee0' : '#c9364a'}" transform="rotate(${i * 9} 200 ${y})"/>`;
      }),
      path('M184 440Q160 372 176 366 192 364 196 416 202 364 218 366 234 374 212 440Z', '#1d1d2b'),
    ],
  },
  paradise: {
    ...{ paper: '#1a1423', ink: '#f3dfb4', at: 452 },
    art: [
      circle(200, 214, 150, '#2b2038'),
      // The light that someone falls out of.
      times(24, (i) =>
        path('M196 84 200 -40 204 84Z', '#f3dfb4', `transform="rotate(${i * 15} 200 214)"`),
      ),
      circle(200, 214, 92, '#f3dfb4'),
      path(
        'M200 150Q262 170 292 232 246 214 224 226 236 262 200 330 164 262 176 226 154 214 108 232 138 170 200 150Z',
        '#1a1423',
        'transform="rotate(180 200 236)"',
      ),
      circle(200, 318, 15, '#1a1423'),
    ],
  },
  arden: {
    ...{ paper: '#e6e0c4', ink: '#22301f', at: 44 },
    art: [
      times(9, (i) =>
        path(`M${20 + i * 46} 600V${300 - (i % 3) * 34}h${12 + (i % 2) * 6}V600Z`, '#5a4630'),
      ),
      times(26, (i) =>
        circle(
          (i * 73) % 420,
          262 + ((i * 47) % 128),
          34 + ((i * 13) % 20),
          ['#4e6b3a', '#6d8a49', '#38522f'][i % 3],
        ),
      ),
      path('M0 560Q200 520 400 566V600H0Z', '#38522f'),
      // A letter that a lover has pinned to a tree.
      path('M176 432h50v64h-50z', '#fbf6e6', 'transform="rotate(-5 200 460)"'),
      path('M201 482Q180 464 190 455 198 450 201 460 204 450 212 455 222 464 201 482Z', '#b23a48'),
    ],
  },
};

const browser = await chromium.launch({ executablePath: findBrowser() });
const page = await browser.newPage({
  viewport: { width: 400, height: 600 },
  deviceScaleFactor: 1.5,
});
for (const language of ['en', 'zh-Hans']) {
  const books = JSON.parse(readFileSync(here(`samples.${language}.json`), 'utf8'));
  for (const { title, author, book: cover } of books) {
    const { paper, ink, at, panel, art } = covers[cover.split('-')[0]];
    const [name] = title.split(/[:：;；]/);
    const isLong = language === 'en' ? name.length > 18 : name.length > 6;
    await page.setContent(`<style>
      body { margin: 0; background: ${paper}; color: ${ink}; font-family: 'Liberation Serif', 'Noto Serif CJK SC', serif; }
      svg { position: absolute; inset: 0; }
      div { position: absolute; top: ${at}px; left: 32px; right: 32px; text-align: center; }
      div[data-panel] { background: ${panel}; padding: 26px 12px; }
      b { display: block; font-size: ${name.length > 30 ? 31 : isLong ? 38 : language === 'en' ? 46 : 54}px; line-height: 1.12; letter-spacing: ${language === 'en' ? 0 : '0.08em'}; text-wrap: balance; }
      span { display: block; margin-top: 14px; font-size: 21px; letter-spacing: 0.06em; }
    </style><svg viewBox="0 0 400 600">${[art].flat(9).join('')}</svg>
    <div ${panel ? 'data-panel' : ''}><b></b><span></span></div>`);
    await page.evaluate(
      ([name, author]) => {
        document.querySelector('b').textContent = name;
        document.querySelector('span').textContent = author;
      },
      [name, author],
    );
    const png = (await page.screenshot()).toString('base64');
    const webp = await page.evaluate(async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      canvas.getContext('2d').drawImage(image, 0, 0);
      return canvas.toDataURL('image/webp', 0.84).split(',')[1];
    }, png);
    writeFileSync(here(`../public/samples/${cover}.webp`), Buffer.from(webp, 'base64'));
  }
}
await browser.close();
