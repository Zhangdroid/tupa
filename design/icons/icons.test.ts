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
      expect(swift).toContain(`"${data}"`);
      expect(kotlin).toContain(`"${data}"`);
    }
  }
});

test('an icon is either a lit thing or a plain line, in commands every platform reads', () => {
  for (const [name, icon] of Object.entries(icons)) {
    expect(Object.keys(icon), name).toEqual('line' in icon ? ['line'] : ['solid', 'lit']);
    for (const data of Object.values(icon)) expect(data, name).toMatch(/^M[-\d. MLQCZ]+$/);
  }
});
