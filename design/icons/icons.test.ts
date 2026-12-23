import { readdir, readFile } from 'node:fs/promises';
import { expect, test } from 'vite-plus/test';
import { icons } from './generated/icons';

const read = (name: string) => readFile(new URL(`generated/${name}`, import.meta.url), 'utf8');

test('every platform has the same icons', async () => {
  const files = await readdir(new URL('generated/svg/', import.meta.url));
  expect(files.sort()).toEqual(
    Object.keys(icons)
      .map((name) => `${name}.svg`)
      .sort(),
  );
  const [swift, kotlin] = await Promise.all([read('TupaIcons.swift'), read('TupaIcons.kt')]);
  for (const icon of Object.values(icons)) {
    for (const data of Object.values(icon)) {
      if (typeof data !== 'string') continue;
      expect(swift).toContain(`"${data}"`);
      expect(kotlin).toContain(`"${data}"`);
    }
  }
});

test('an icon is either a lit thing or a plain line, in commands every platform reads', () => {
  for (const [name, icon] of Object.entries(icons)) {
    expect(Object.keys(icon), name).toEqual(
      'line' in icon ? ['line'] : ['solid', 'lit', 'outside', 'lamp'],
    );
    for (const data of Object.values(icon))
      if (typeof data === 'string') expect(data, name).toMatch(/^M[-\d. MLQCZ]+$/);
  }
});

test('the light on glass comes out of the opening', () => {
  for (const [name, icon] of Object.entries(icons)) {
    if (!('lamp' in icon)) continue;
    const [x, y, half] = icon.lamp;
    const numbers = icon.lit.match(/[\d.]+/g)!.map(Number);
    // Every point of the opening, also those that only bend a curve, is near its middle.
    for (let i = 0; i < numbers.length; i += 2) {
      expect(Math.abs(numbers[i]! - x), name).toBeLessThan(half + 0.6);
      expect(Math.abs(numbers[i + 1]! - y), name).toBeLessThan(half + 0.6);
    }
  }
});
