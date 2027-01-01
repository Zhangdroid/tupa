import { expect, test } from 'vite-plus/test';
import { partAround, placed } from './middle';

test('A point in the middle keeps the whole picture', () => {
  expect(partAround({ x: 0.5, y: 0.5 })).toEqual({ x: 0, y: 0, width: 1, height: 1 });
});

test('Another point becomes the middle, and nothing reaches over an edge', () => {
  const part = partAround({ x: 0.7, y: 0.25 });
  expect(part.x).toBeCloseTo(0.4);
  expect(part.width).toBeCloseTo(0.6);
  expect(part.y).toBeCloseTo(0);
  expect(part.height).toBeCloseTo(0.5);
  // A corner leaves at least two fifths of each side.
  expect(partAround({ x: 0, y: 1 }).width).toBeCloseTo(0.4);
  expect(partAround({ x: 0, y: 1 }).y).toBeCloseTo(0.6);
});

test('A window is full of the picture, with the point in its middle', () => {
  const part = partAround({ x: 0.7, y: 0.5 });
  for (const ratio of [0.5, 1.7]) {
    const { left, top, width, height } = placed(part, { width: 400, height: 300 }, ratio);
    expect(left + 0.7 * width).toBeCloseTo(0.5);
    expect(top + 0.5 * height).toBeCloseTo(0.5);
    expect(left).toBeLessThanOrEqual(1e-9);
    expect(left + width).toBeGreaterThanOrEqual(1 - 1e-9);
    expect(top).toBeLessThanOrEqual(1e-9);
  }
});
