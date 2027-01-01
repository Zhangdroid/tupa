import { expect, test } from 'vite-plus/test';
import { toPixels, toPosition } from './segmented';

const edges = [10, 90, 210, 260];

test('the selection covers a segment of any width', () => {
  expect([1, 2].map((position) => toPixels(edges, position))).toEqual([90, 210]);
  expect(toPixels(edges, 1.5)).toBe(150);
});

test('a pointer finds its segment, also past either end', () => {
  for (const position of [-0.2, 0, 0.5, 1.25, 2.9, 3.2])
    expect(toPosition(edges, toPixels(edges, position))).toBeCloseTo(position);
});
