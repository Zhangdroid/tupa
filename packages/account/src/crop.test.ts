import { expect, it } from 'vite-plus/test';
import { firstCrop, inside, move, partOf } from './crop';

const wide = { width: 4000, height: 2000 };

it('starts with the largest square and a little above the middle', () => {
  expect(firstCrop(wide)).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
  expect(firstCrop({ width: 1000, height: 3000 })).toEqual({ x: 0.5, y: 0.4, zoom: 1 });
  expect(partOf(wide, firstCrop(wide)).width).toBe(2000);
});

it('follows the finger and never shows an edge', () => {
  const start = firstCrop(wide);
  expect(move(start, wide, 0.5, 0)).toEqual({ x: 0.25, y: 0.5, zoom: 1 });
  expect(move(start, wide, 9, 9)).toEqual({ x: 0.25, y: 0.5, zoom: 1 });
  const near = inside({ x: 0.5, y: 0.5, zoom: 2 }, wide);
  expect(move(near, wide, 0, -0.5)).toEqual({ x: 0.5, y: 0.75, zoom: 2 });
  expect(inside({ x: 0, y: 0, zoom: 99 }, wide)).toEqual({ x: 0.0625, y: 0.125, zoom: 4 });
});

it('cuts other shapes too', () => {
  const cover = firstCrop(wide, 2 / 3);
  expect(partOf(wide, cover, 2 / 3).height).toBeCloseTo(2000);
  expect(partOf(wide, cover, 2 / 3).width).toBeCloseTo(4000 / 3);
  const film = firstCrop(wide, 4);
  expect(partOf(wide, film, 4)).toEqual({ width: 4000, height: 1000 });
  expect(film).toEqual({ x: 0.5, y: 0.4, zoom: 1 });
  expect(move(film, wide, 0, 9, 4).y).toBe(0.25);
});
