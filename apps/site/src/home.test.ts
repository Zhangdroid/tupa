import { readFileSync } from 'node:fs';
import { expect, test } from 'vite-plus/test';

test('the home page leaves the attribute of photo pages to the shared stage', () => {
  // The stage removes `data-night` where no photo is, and the navigation would be dark on dark.
  for (const file of ['../index.html', './style.css', './sections/HeroSection.tsx'])
    expect(readFileSync(new URL(file, import.meta.url), 'utf8')).not.toContain('data-night');
});
