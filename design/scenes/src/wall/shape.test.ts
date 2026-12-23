import { expect, test } from 'vite-plus/test';
import { depths } from './shape';

test('a thing is thickest in its middle', () => {
  const side = 9;
  const far = depths(
    Uint8Array.from({ length: side * side }, (_, at) => {
      const [x, y] = [at % side, Math.floor(at / side)];
      return Number(x > 0 && x < 8 && y > 0 && y < 8);
    }),
    side,
  );
  const row = [...far.slice(4 * side, 5 * side)];
  expect(row).toEqual([0, 1, 2, 3, 4, 3, 2, 1, 0]);
});
