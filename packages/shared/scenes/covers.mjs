// Takes the still pictures in `src/covers` from the renderer again. Run it after every change to a
// scene, the light or the palette:
//
//   node packages/shared/scenes/covers.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { findBrowser } from '../../../scripts/verify/browser.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { createCloud } from './src/cloud';
      import { sceneNames } from './src/names';
      import { palette } from './src/palettes';
      import { SceneRenderer } from './src/renderer';
      Object.assign(window, { createCloud, sceneNames, palette, SceneRenderer });`,
    resolveDir: here,
  },
  bundle: true,
  write: false,
});

/** In CSS pixels, of which each becomes two in the file. */
const shapes = {
  tall: { width: 500, height: 695, place: { x: 0, y: 40, width: 500, height: 500 } },
  wide: { width: 500, height: 260, place: { x: 178, y: -6, width: 262, height: 262 } },
};

const browser = await chromium.launch({
  executablePath: findBrowser(),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ deviceScaleFactor: 4 });
await page.addScriptTag({ content: outputFiles[0].text });
for (const name of await page.evaluate(() => window.sceneNames)) {
  for (const [shape, size] of Object.entries(shapes)) {
    const picture = await page.evaluate(
      ({ name, width, height, place }) => {
        const canvas = document.createElement('canvas');
        canvas.style.cssText = `position:fixed;width:${width}px;height:${height}px`;
        document.body.append(canvas);
        const renderer = new window.SceneRenderer(canvas);
        renderer.add(window.createCloud(name, 1024 * 512));
        renderer.draw({
          from: name,
          to: name,
          morph: 0,
          gathered: 1,
          angle: 0,
          time: 1,
          palette: window.palette.dark,
          sharpness: 4,
          place,
        });
        const cover = document.createElement('canvas');
        [cover.width, cover.height] = [width * 2, height * 2];
        const context = cover.getContext('2d');
        // The night behind the scene ends in the dark page color, where the words stand.
        const night = context.createLinearGradient(0, 0, 0, cover.height);
        for (const [at, color] of [
          [0, '#1f4643'],
          [0.35, '#193634'],
          [0.62, '#142523'],
          [0.85, '#0f1312'],
        ])
          night.addColorStop(at, color);
        context.fillStyle = night;
        context.fillRect(0, 0, cover.width, cover.height);
        context.imageSmoothingQuality = 'high';
        context.drawImage(canvas, 0, 0, cover.width, cover.height);
        renderer.dispose();
        canvas.remove();
        return cover.toDataURL('image/webp', 0.84).split(',')[1];
      },
      { name, ...size },
    );
    writeFileSync(`${here}src/covers/${name}-${shape}.webp`, Buffer.from(picture, 'base64'));
  }
}
await browser.close();
