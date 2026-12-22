import { expect, test } from 'vite-plus/test';
import { Spring, stepSprings } from './motion';

const settle = () => {
  let frames = 0;
  while (stepSprings(1 / 60) && frames < 1000) frames++;
  return frames;
};

test('a spring reaches its target and then stops asking for frames', () => {
  const spring = new Spring(0, 'morph');
  expect(stepSprings(1 / 60)).toBe(false);
  spring.to(1);
  expect(settle()).toBeLessThan(120);
  expect(spring.x).toBe(1);
  expect(stepSprings(1 / 60)).toBe(false);
});

test('a new target keeps the velocity', () => {
  const spring = new Spring(0, 'morph').to(1);
  for (let i = 0; i < 6; i++) stepSprings(1 / 60);
  const { v } = spring;
  expect(v).toBeGreaterThan(0);
  spring.to(0);
  expect(spring.v).toBe(v);
  settle();
  expect(spring.x).toBe(0);
});

test('a kick moves a resting spring and lets it return', () => {
  const spring = new Spring(2, 'slosh');
  spring.kick(50);
  stepSprings(1 / 60);
  expect(spring.x).toBeGreaterThan(2);
  settle();
  expect(spring.x).toBe(2);
});
