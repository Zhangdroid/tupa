import { expect, it } from 'vite-plus/test';
import { foldAt, shadeFrom, type Point } from './fold';

const area = (shape: readonly Point[]) =>
  Math.abs(
    shape.reduce((sum, [x, y], at) => {
      const [nextX, nextY] = shape[(at + 1) % shape.length]!;
      return sum + x * nextY - nextX * y;
    }, 0),
  ) / 2;

it('leaves the page flat until its corner moves', () => {
  expect(foldAt(300, 500, false, [300, 500])).toBeUndefined();
});

it('folds straight when the corner goes straight to the left', () => {
  const { kept, flap, on, way, out } = foldAt(300, 500, false, [100, 500])!;
  expect(area(kept)).toBeCloseTo(200 * 500);
  expect(area(flap)).toBeCloseTo(100 * 500);
  expect(on[0]).toBeCloseTo(200);
  expect(way[0]).toBeCloseTo(1);
  expect(out[0]).toBeCloseTo(-1);
  expect(Math.min(...flap.map(([x]) => x))).toBeCloseTo(100);
});

it('never tears the page off, and never loses any of it', () => {
  for (const top of [true, false])
    for (const to of [
      [-900, 0],
      [250, 90],
      [40, 460],
      [-100, 800],
    ] as Point[]) {
      const { kept, flap } = foldAt(300, 500, top, to)!;
      expect(area(kept) + area(flap)).toBeCloseTo(300 * 500);
      // Whatever is bound stays where it is.
      for (const [x] of kept) expect(x).toBeGreaterThan(-0.01);
    }
});

it('ends with the whole page on the other side', () => {
  const { kept, flap } = foldAt(300, 500, false, [-300, 500])!;
  expect(area(kept)).toBeCloseTo(0);
  expect(area(flap)).toBeCloseTo(300 * 500);
});

it('finds its line again in a box of another size', () => {
  expect(
    shadeFrom(
      [200, 100],
      [50, 0],
      [1, 0],
      [
        ['red', 0],
        ['blue', 10],
      ],
    ),
  ).toBe('linear-gradient(90.00deg, red 50.0px, blue 60.0px)');
});
