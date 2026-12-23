import { expect, it } from 'vite-plus/test';
import { createCloud } from './cloud';
import { sceneNames } from './names';

it.each(sceneNames)(
  '%s stays inside the frame and is the same every time',
  (name) => {
    const count = 1024 * 8;
    const { position, look } = createCloud(name, count);
    for (let i = 0; i < position.length; i += 4) {
      expect(Math.abs(position[i]!)).toBeLessThan(1.65);
      expect(Math.abs(position[i + 1]!)).toBeLessThan(1.65);
      expect(look[i + 2]).toBeGreaterThan(0);
    }
    // Every scene has light in it. That is what ties them together.
    expect(look.filter((value, i) => i % 4 === 1 && value > 0.8).length).toBeGreaterThan(
      count / 100,
    );
    expect(createCloud(name, count).position).toEqual(position);
    // Placing the points takes a small computer some seconds.
  },
  30_000,
);
