/*
 * Turns the frames from render.mjs into what the page loads: node models/pack.mjs
 * Each film keeps one whole picture, and only the part that moves from its other frames.
 */
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const out = new URL('../src/models/', import.meta.url);
const from = process.env.OUT ?? out;
/** `rest` is the frame kept whole. `areas` are parts that move by themselves, in fractions. */
const FILMS = {
  phone: { count: 12, rest: 11, areas: [[0, 0, 1, 1]] },
  padlock: { count: 16, rest: 15, areas: [[0, 0, 1, 1]] },
  cabinet: {
    count: 24, rest: 0,
    areas: [[0, 0, 0.5, 0.545], [0.5, 0, 0.5, 0.545], [0, 0.545, 0.5, 0.455], [0.5, 0.545, 0.5, 0.455]],
  },
}; // prettier-ignore

const picture = async (name) =>
  `data:image/png;base64,${(await readFile(new URL(`${from}${name}.png`))).toString('base64')}`;
const save = (name, url) =>
  writeFile(new URL(`${name}.webp`, out), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));

const pack = async ({ urls, rest, areas }) => {
  const images = await Promise.all(
    urls.map(async (src) => {
      const image = Object.assign(new Image(), { src });
      await image.decode();
      return image;
    }),
  );
  const [width, height] = [images[0].width, images[0].height];
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const pixels = images.map((image) => {
    const c = canvas(width, height).getContext('2d', { willReadFrequently: true });
    c.drawImage(image, 0, 0);
    return c.getImageData(0, 0, width, height).data;
  });
  const whole = canvas(width, height);
  whole.getContext('2d').drawImage(images[rest], 0, 0);
  const strips = areas.map((area) => {
    const [left, top, w, h] = area.map((v, i) => Math.round(v * (i % 2 ? height : width)));
    let [x0, y0, x1, y1] = [left + w, top + h, left, top];
    for (const data of pixels)
      for (let y = top; y < top + h; y++)
        for (let x = left; x < left + w; x++) {
          const i = (y * width + x) * 4;
          const gap = [0, 1, 2, 3].some((k) => Math.abs(data[i + k] - pixels[rest][i + k]) > 5);
          if (!gap) continue;
          [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)];
        } // prettier-ignore
    const [bw, bh] = [x1 - x0, y1 - y0];
    const columns = Math.min(images.length, Math.floor(4096 / bw));
    const sheet = canvas(columns * bw, Math.ceil(images.length / columns) * bh);
    const c = sheet.getContext('2d');
    images.forEach((image, i) =>
      c.drawImage(image, x0, y0, bw, bh, (i % columns) * bw, Math.floor(i / columns) * bh, bw, bh),
    );
    return { url: sheet.toDataURL('image/webp', 0.86), at: [x0, y0, bw, bh], columns };
  });
  return { url: whole.toDataURL('image/webp', 0.88), size: [width, height], strips };
};

const browser = await chromium.launch();
const page = await browser.newPage();
const index = {};
for (const [name, { count, rest, areas }] of Object.entries(FILMS)) {
  const urls = await Promise.all(Array.from({ length: count }, (_, i) => picture(`${name}-${i}`)));
  const { url, size, strips } = await page.evaluate(pack, { urls, rest, areas });
  await save(name, url);
  for (const [i, strip] of strips.entries()) await save(`${name}-film-${i}`, strip.url);
  index[name] = { size, count, strips: strips.map(({ at, columns }) => ({ at, columns })) };
}
const suitcase = { suitcase: 0, 'suitcase-ground': 1, 'suitcase-above': 2 };
for (const [name, i] of Object.entries(suitcase)) {
  const { url } = await page.evaluate(pack, {
    urls: [await picture(`suitcase-${i}`)],
    rest: 0,
    areas: [],
  });
  await save(name, url);
}
await writeFile(new URL('films.json', out), `${JSON.stringify(index, null, 2)}\n`);
await browser.close();
