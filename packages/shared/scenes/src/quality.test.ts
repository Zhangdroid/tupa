import { expect, it } from 'vite-plus/test';
import { Quality } from './stage';

/** Runs frames of one length and returns the time after them. */
const run = (quality: Quality, from: number, elapsed: number, seconds: number) => {
  let now = from;
  while (now < from + seconds * 1000) quality.frame((now += elapsed), elapsed);
  return now;
};

it('keeps the finest grain through a busy start', () => {
  const quality = new Quality();
  run(quality, 0, 60, 5);
  quality.pause(5000);
  run(quality, 5000, 60, 1.9);
  expect(quality.current).toEqual({ sharpness: 3, stride: 1 });
});

it('lowers the resolution before the number of grains, and recovers', () => {
  const quality = new Quality();
  quality.pause(0);
  let now = run(quality, 0, 40, 4);
  expect(quality.current).toEqual({ sharpness: 2, stride: 1 });
  now = run(quality, now, 40, 30);
  expect(quality.current).toEqual({ sharpness: 1, stride: 2 });
  now = run(quality, now, 16, 8);
  expect(quality.current).toEqual({ sharpness: 1.5, stride: 2 });
  run(quality, now, 16, 8);
  expect(quality.current).toEqual({ sharpness: 1.5, stride: 2 });
});

it('keeps the finest grain when only the screen is slow, as in battery saver', () => {
  const quality = new Quality();
  quality.pause(0);
  for (let now = 0; now < 30_000; now += 33) quality.frame(now, 33, false);
  expect(quality.current).toEqual({ sharpness: 3, stride: 1 });
});
