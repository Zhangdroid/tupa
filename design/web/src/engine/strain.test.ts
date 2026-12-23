import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { Strain } from './strain';
import { movesGlass } from './stage';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A graphics chip that needs this many milliseconds for each frame. */
const chip = (needs: number) => {
  const gl = {
    SIGNALED: 1,
    isContextLost: () => false,
    fenceSync: () => ({ done: performance.now() + needs }),
    flush() {},
    getSyncParameter: ({ done }: { done: number }) => (performance.now() >= done ? 1 : 0),
    deleteSync() {},
  };
  return gl as unknown as WebGL2RenderingContext;
};

it('knows a busy graphics chip from a screen that shows few frames', () => {
  for (const [needs, behind] of [
    [6, false],
    [30, true],
  ] as const) {
    const strain = new Strain(chip(needs));
    for (let i = 0; i < 5; i++) {
      strain.measure();
      vi.advanceTimersByTime(33);
    }
    expect(strain.behind).toBe(behind);
  }
});

it('does not keep the page drawing for an animation that never ends', () => {
  const animation = (endTime: number) =>
    ({ playState: 'running', effect: { getComputedTiming: () => ({ endTime }) } }) as Animation;
  vi.stubGlobal('KeyframeEffect', class {});
  expect(movesGlass(animation(300))).toBe(true);
  expect(movesGlass(animation(Infinity))).toBe(false);
  // The page of a scroll position is never over.
  vi.stubGlobal('document', { timeline: {} });
  expect(movesGlass({ ...animation(300), timeline: {} } as Animation)).toBe(false);
});
