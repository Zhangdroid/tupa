import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { Turn } from './turn';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Draws until it rests, and says after how many frames of a sixtieth of a second. */
const settle = (turn: Turn) => {
  for (let i = 1; i < 2000; i++) if (!turn.step(1 / 60)) return i;
  throw Error('It never rests.');
};

test('a model that nobody touches draws nothing', () => {
  const turn = new Turn(-0.36);
  expect(turn.isHome).toBe(true);
  expect(turn.step(1 / 60)).toBe(false);
});

test('it leans to the mouse, rests there and comes home when the mouse leaves', () => {
  const turn = new Turn(-0.36);
  turn.lean(1);
  settle(turn);
  expect(turn.x).toBeCloseTo(0.06, 2);
  turn.leave();
  expect(settle(turn)).toBeLessThan(180);
  expect(turn.isHome).toBe(true);
});

test('it can be dragged all the way around, stays a moment and comes home', () => {
  const turn = new Turn(-0.36);
  const wake = vi.fn();
  turn.grab();
  for (let i = 0; i < 23; i++) turn.drag(0.1, 1 / 60);
  turn.release(wake);
  settle(turn);
  expect(turn.isHome).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(wake).toHaveBeenCalledOnce();
  const from = turn.x;
  settle(turn);
  expect(turn.isHome).toBe(true);
  // The short way, not back through all the turns.
  expect(from).toBeGreaterThan(6);
});

test('it does not run on when it was held still before it was let go', () => {
  const turn = new Turn(0);
  turn.grab();
  turn.drag(0.2, 1 / 60);
  vi.advanceTimersByTime(200);
  turn.release(() => {});
  const { x } = turn;
  settle(turn);
  expect(turn.x).toBe(x);
});
