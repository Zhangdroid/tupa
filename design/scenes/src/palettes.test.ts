import { readFileSync } from 'node:fs';
import { expect, it } from 'vite-plus/test';
import { palette } from './palettes';

it('has the same colors on iPhone', () => {
  const swift = readFileSync(
    new URL('../native/Sources/TupaScenes/Scene.swift', import.meta.url),
    'utf8',
  );
  const found = [...swift.matchAll(/0x([0-9A-F]{6})/g)].map(([, hex]) => `#${hex!.toLowerCase()}`);
  expect(found).toEqual([palette.light, palette.dark].flatMap((colors) => Object.values(colors)));
});
