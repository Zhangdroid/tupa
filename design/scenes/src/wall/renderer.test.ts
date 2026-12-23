import { expect, test } from 'vite-plus/test';
import { lightsOf, stepOf } from './renderer';

const opening = { x: 40, bottom: 200, width: 46, height: 110 };

test('shows one light for each thing', () => {
  for (const things of [0, 1, 7, 40]) expect(lightsOf(opening, things).lights).toHaveLength(things);
});

test('keeps the view free however much is kept', () => {
  for (const things of [100, 1400, 100_000]) {
    const { tall, lights } = lightsOf(opening, things);
    const top = Math.min(...lights.map(({ y }) => y)) - tall;
    expect(opening.bottom - top).toBeLessThan(opening.height * 0.36);
  }
});

test('the lights stand on a step below the view, which is lower when they are few', () => {
  for (const things of [1, 14, 1400]) {
    const { tall, lights } = lightsOf(opening, things);
    const top = Math.min(...lights.map(({ y }) => y)) - tall;
    expect(opening.bottom - stepOf([opening], [things]) * opening.height).toBeLessThan(top);
  }
  expect(stepOf([opening, opening], [2, 0])).toBeLessThan(stepOf([opening, opening], [1400, 0]));
  expect(stepOf([opening], [0])).toBe(0);
});
