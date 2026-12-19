// Render the original scenery as independently composited planes for SwiftUI.
import fs from 'node:fs';
import sharp from 'sharp';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const output = mkdtempSync(join(tmpdir(), 'covers-'));
const file = join(output, 'cover.cjs');
buildSync({
  stdin: {
    contents:
      "export * from './packages/tokens/src/cover-shapes';export * from './packages/tokens/src/index'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  outfile: file,
});
const { drawCover, coverPalette } = createRequire(import.meta.url)(file);
rmSync(output, { recursive: true });
const marks = (list) =>
  list
    .filter((m) => m.d)
    .map(
      (m) =>
        '<path d="' +
        m.d +
        '" fill="' +
        (typeof m.fill === 'string' ? m.fill : 'url(#' + m.fill.gradient + ')') +
        '" opacity="' +
        (m.opacity ?? 1) +
        '"/>',
    )
    .join('');
async function render(scene, seed, season, sky, landmark) {
  for (const [layout, ratio] of [
    ['wide-', 0.65],
    ['hero-', 1.15],
    ['', 1.65],
  ]) {
    const d = drawCover({
      scene,
      seed,
      season,
      sky,
      variant: 'hero',
      aspect: ratio,
      code: 'SAN',
      landmark,
      palette: coverPalette(scene, sky, season, 'light'),
    });
    const defs = d.gradients
      .map(
        (g) =>
          '<' +
          g.kind +
          'Gradient id="' +
          g.name +
          '" ' +
          (g.kind === 'linear' ? 'x1="0" y1="0" x2="0" y2="1"' : '') +
          '>' +
          g.stops
            .map(
              ([c, o, a]) =>
                '<stop offset="' + o + '" stop-color="' + c + '" stop-opacity="' + a + '"/>',
            )
            .join('') +
          '</' +
          g.kind +
          'Gradient>',
      )
      .join('');
    const layers = d.layers.map(
      (l, i) =>
        marks(l.marks.filter((m) => !m.motion)) +
        (l.mirror
          ? '<clipPath id="m' +
            i +
            '"><rect x="-1" y="' +
            l.mirror.axis +
            '" width="392" height="800"/></clipPath><g clip-path="url(#m' +
            i +
            ')" opacity="' +
            l.mirror.opacity +
            '"><g transform="matrix(1 0 0 -1 0 ' +
            2 * l.mirror.axis +
            ')">' +
            marks(l.mirror.marks) +
            '</g></g>'
          : ''),
    );
    const planes = [
      ['sky', marks(d.sky.filter((m) => !m.motion))],
      ['air', marks(d.sky.filter((m) => m.motion === 'air'))],
      ...(scene === 'coast'
        ? [['beacon', marks(d.layers.flatMap((l) => l.marks).filter((m) => m.motion === 'beacon'))]]
        : []),
      ['far', marks([d.lettering.fade]) + layers[0]],
      ['middle', layers.slice(1, -1).join('')],
      ['land', layers.at(-1) + marks(d.front) + (d.veil ? marks([d.veil]) : '')],
    ];
    for (const [side, content] of planes) {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="1170" height="' +
        Math.round(1170 * ratio) +
        '" viewBox="0 ' +
        d.top +
        ' ' +
        d.width +
        ' ' +
        d.height +
        '"><defs>' +
        defs +
        '</defs>' +
        content +
        '</svg>';
      const name = scene + '-' + layout + side,
        folder = 'Trip/Assets.xcassets/' + name + '.imageset';
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(
        folder + '/Contents.json',
        JSON.stringify({
          images: [{ filename: name + '.png', scale: '3x', idiom: 'universal' }],
          info: { version: 1, author: 'xcode' },
        }),
      );
      await sharp(Buffer.from(svg))
        .png({ palette: true, colours: 256, dither: 0.3 })
        .toFile(folder + '/' + name + '.png');
    }
  }
}
for (let a of [
  ['coast', 'San Diego', 'winter', 'dusk'],
  ['city', '東京と京都', 'spring', 'dawn', 'pagoda'],
  ['mountains', 'Madeira', 'summer', 'day'],
  ['desert', 'Seville', 'summer', 'dusk'],
  ['snow', 'Iceland', 'winter', 'night'],
  ['countryside', 'Porto', 'autumn', 'dawn'],
  ['tropics', 'Lisbon', 'summer', 'day'],
])
  await render(...a);
