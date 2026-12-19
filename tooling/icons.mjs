// Build iOS assets from the same 24-point paths and palettes used on the web.
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { glyph } from '../packages/tokens/src/glyph.ts';
import { glyphShapes } from '../packages/tokens/src/glyph-shapes.ts';
import lines from '../packages/tokens/src/action-lines.json' with { type: 'json' };
async function asset(name, variants, template = false) {
  const folder = new URL('../Trip/Assets.xcassets/' + name + '.imageset/', import.meta.url);
  await mkdir(folder, { recursive: true });
  const images = [];
  for (const [appearance, body] of Object.entries(variants)) {
    const filename = name + '-' + appearance + '.png';
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="144" height="144">' +
      body +
      '</svg>';
    await sharp(Buffer.from(svg)).png().toFile(new URL(filename, folder).pathname);
    images.push({
      filename,
      idiom: 'universal',
      scale: '3x',
      ...(appearance === 'dark'
        ? { appearances: [{ appearance: 'luminosity', value: 'dark' }] }
        : {}),
    });
  }
  const contents = {
    images,
    info: { version: 1, author: 'xcode' },
    properties: { 'template-rendering-intent': template ? 'template' : 'original' },
  };
  await writeFile(new URL('Contents.json', folder), JSON.stringify(contents, null, 2) + '\n');
}
for (const [name, path] of Object.entries(lines)) {
  await asset(
    'action-' + name,
    {
      light:
        '<g stroke="black" fill="none" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">' +
        path +
        '</g>',
    },
    true,
  );
}
for (const [name, s] of Object.entries(glyphShapes)) {
  const variants = {};
  for (const theme of ['light', 'dark']) {
    const paint = glyph[theme][name];
    variants[theme] = `<defs>
 <linearGradient id="fill" x2="0" y2="1"><stop stop-color="${paint.top}"/><stop offset="1" stop-color="${paint.bottom}"/></linearGradient>
 <linearGradient id="rim" x2="0" y2="1"><stop stop-color="${glyph.highlight}" stop-opacity="${glyph.highlightOpacity}"/><stop offset="${glyph.highlightReach}" stop-color="white" stop-opacity="0"/></linearGradient>
 </defs><g transform="${s.fit}">
 <path d="${s.area}" fill="url(#fill)" fill-rule="evenodd"/>
 ${s.rod ? '<path d="' + s.rod + '" fill="none" stroke="url(#fill)" stroke-width="' + glyph.rod / s.scale + '" stroke-linecap="round"/>' : ''}
 ${s.detail ? '<path d="' + s.detail + '" fill="' + glyph.detail + '"/>' : ''}
 <path d="${s.area}" fill="none" stroke="url(#rim)" stroke-width="${glyph.rim.regular / s.scale}" stroke-linejoin="round"/>
 </g>`;
  }
  await asset('glyph-' + name, variants);
}
