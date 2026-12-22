import { describe, expect, it } from 'vite-plus/test';
import { leanFor } from './lean';

describe('the light on the ground', () => {
  it('leans towards a mouse on either side', () => {
    expect(leanFor(80, 40).angle).toBeGreaterThan(10);
    expect(leanFor(-80, 40).angle).toBeCloseTo(-leanFor(80, 40).angle);
    expect(leanFor(0, 40).angle).toBe(0);
  });
  it('ignores a mouse that is far away', () => {
    expect(leanFor(400, 0)).toEqual({ angle: 0, pull: 0 });
  });
  it('does not jump at the edge of its reach', () => {
    expect(Math.abs(leanFor(318, 0).angle)).toBeLessThan(0.1);
  });
});
