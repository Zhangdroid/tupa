/// <reference types="vite-plus/client" />
import { expect, it } from 'vite-plus/test';
import swift from '../native/Sources/TupaScenes/Scene.swift?raw';
import { palette } from './palettes';

it('has the same colors on iPhone', () => {
  const found = [...swift.matchAll(/0x([0-9A-F]{6})/g)].map(([, hex]) => `#${hex!.toLowerCase()}`);
  expect(found).toEqual([palette.light, palette.dark].flatMap((colors) => Object.values(colors)));
});
