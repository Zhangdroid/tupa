import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';

const root = fileURLToPath(new URL('../../../..', import.meta.url));

// On glass a second part shines over the opening. It would stay on in a thing whose light is off.
test('a style that turns a light off also turns its glow on glass off', () => {
  const files = [
    'packages/web/{core,ui,map}',
    'packages/*/*/src',
    'apps/*/web',
    'services/*/src',
  ].flatMap((folder) => globSync(`${folder}/**/*.css`, { cwd: root }));
  const forgotten = files.filter((file) => {
    const css = readFileSync(`${root}/${file}`, 'utf8');
    const off = /\.t-lit[^{]*\{\s*fill: (none|currentColor|var\(--t-page\)|color-mix)/.test(css);
    return off && !css.includes('--t-lamp: 0');
  });
  expect(forgotten).toEqual([]);
});
