// Makes the scenes in `views`, which people see through the windows of a wall, into pictures for the
// iPhone. The web draws the same files itself. Run it after every change to one of them:
//
//   node packages/design/scenes/views.mjs
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { findBrowser } from '../../../scripts/verify/browser.mjs';

const from = fileURLToPath(new URL('views', import.meta.url));
const to = fileURLToPath(new URL('native/Sources/TupaScenes/Views', import.meta.url));
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });

const browser = await chromium.launch({ executablePath: findBrowser() });
const page = await browser.newPage();
for (const file of readdirSync(from)) {
  const picture = await page.evaluate(
    async (drawing) => {
      const image = new Image();
      image.src = `data:image/svg+xml,${encodeURIComponent(drawing)}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: image.width, height: image.height });
      canvas.getContext('2d').drawImage(image, 0, 0);
      return canvas.toDataURL('image/webp', 0.92);
    },
    readFileSync(join(from, file), 'utf8'),
  );
  const [, data] = picture.split(',');
  writeFileSync(join(to, file.replace('.svg', '.webp')), Buffer.from(data, 'base64'));
}
await browser.close();
