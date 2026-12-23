import { expect, test } from 'vite-plus/test';
import { lightsOf } from './renderer';

const opening = { x: 40, bottom: 200, width: 46, height: 110 };

test('shows one light for each thing', () => {
  for (const things of [0, 1, 7, 40]) expect(lightsOf(opening, things).lights).toHaveLength(things);
});

test('keeps the icon free however much is kept', () => {
  for (const things of [100, 1400, 100_000]) {
    const { tall, lights } = lightsOf(opening, things);
    const top = Math.min(...lights.map(({ y }) => y)) - tall;
    expect(opening.bottom - top).toBeLessThan(opening.height * 0.36);
  }
});
