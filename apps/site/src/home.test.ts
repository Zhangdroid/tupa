import { readFileSync } from 'node:fs';
import { expect, test } from 'vite-plus/test';

test('the home page leaves the attribute of photo pages to the shared stage', () => {
  // The stage removes `data-night` where no photo is, and the navigation would be dark on dark.
  for (const file of ['../index.html', './style.css', './sections/HeroSection.tsx'])
    expect(readFileSync(new URL(file, import.meta.url), 'utf8')).not.toContain('data-night');
});

test('the other pages have class names of their own', () => {
  // Both files are loaded on every page, so a name that both use mixes two layouts.
  const names = (file: string) =>
    new Set(
      readFileSync(new URL(file, import.meta.url), 'utf8')
        .replaceAll(/\/\*[\s\S]*?\*\//g, '')
        .match(/\.[a-z][\w-]*/g),
    );
  const home = new Set([...names('./style.css'), ...names('./drawn.css')]);
  const shared = [...names('./pages/pages.css')].filter((name) => home.has(name));
  expect(shared.filter((name) => !name.startsWith('.t-') && name !== '.logo')).toEqual([]);
});
