import { describe, expect, it } from 'vite-plus/test';
import { type Move, moves } from './moves';

describe.each(Object.keys(moves) as Move[])('%s', (move) => {
  const { at, time } = moves[move];
  const read = (part: number) => {
    const { angle = 0, x = 0, y = 0, light = 0 } = at(part);
    // One degree at the rim of an emoji is about as far as this part of its size.
    return [((angle % 360) / 57) * 0.5, x, y, light];
  };
  const frame = 1000 / 60 / time;

  it('starts and ends in the same place', () => {
    for (const value of [...read(0), ...read(1)]) expect(Math.abs(value)).toBeLessThan(1e-6);
  });

  it('starts, moves and stops without a jerk', () => {
    const speeds: number[][] = [];
    for (let part = 0; part < 1 - frame; part += frame)
      speeds.push(read(part + frame).map((value, axis) => value - read(part)[axis]!));
    const change = (a: number[], b: number[]) =>
      Math.max(...a.map((value, axis) => Math.abs(value - b[axis]!)));
    const jerks = speeds.slice(1).map((speed, index) => change(speed, speeds[index]!));
    // In one frame the speed changes by less than a hundredth of the size of the emoji.
    expect(Math.max(...jerks, change(speeds[0]!, [0, 0, 0, 0]))).toBeLessThan(0.01);
  });
});
