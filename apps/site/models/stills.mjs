/*
 * Takes the pictures that stand in for the live models until someone touches them. Run it after
 * a build that shows its scenes: vp build --mode stills, then node models/stills.mjs [name …], and build again.
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp' };
const server = createServer(async ({ url }, response) => {
  const path = url === '/' ? '/index.html' : url;
  try {
    const file = await readFile(new URL(`../dist${path}`, import.meta.url));
    response.setHeader('Content-Type', TYPES[path.split('.').pop()] ?? 'application/octet-stream');
    response.end(file);
  } catch {
    response.writeHead(404).end();
  }
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`http://127.0.0.1:${server.address().port}`);
const wanted = process.argv.slice(2);
for (const [name, stage, model, width] of [
  ['house', '__hosts', 0],
  ['letter', '__letter', 5],
  /* The other places, for the docs. */
  ['nas', '__hosts', 1, 440],
  ['server', '__hosts', 2, 440],
  ['cloud', '__hosts', 3, 440],
]) {
  if (wanted.length && !wanted.includes(name)) continue;
  const url = await page.evaluate(
    ([stage, model, width]) => {
      const { style } = window[stage].canvas;
      if (width) Object.assign(style, { width: `${width}px`, height: `${width / 1.12}px` });
      Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
      window[stage].still_(model, model, 1, 32);
      return window[stage].canvas.toDataURL('image/webp', 0.9);
    },
    [stage, model, width],
  );
  const data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  await writeFile(new URL(`../src/models/${name}.webp`, import.meta.url), data);
  console.log(name, data.length);
}
await browser.close();
server.close();
