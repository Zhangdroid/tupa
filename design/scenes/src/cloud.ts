import { clamp, type Face, rnd, seed } from './geometry';
import { archFaces } from './shapes/arch';
import { bridgeFaces } from './shapes/bridge';
import { cityFaces } from './shapes/city';
import { coastFaces } from './shapes/coast';
import { mountainFaces } from './shapes/mountain';
import { towerFaces } from './shapes/tower';

/** The order fixes each scene's seed, so append new scenes at the end. */
export const sceneNames = ['arch', 'tower', 'bridge', 'mountain', 'coast', 'city'] as const;
export type SceneName = (typeof sceneNames)[number];

const faces: Record<SceneName, () => Face[]> = {
  arch: archFaces,
  tower: towerFaces,
  bridge: bridgeFaces,
  mountain: mountainFaces,
  coast: coastFaces,
  city: cityFaces,
};

export interface Cloud {
  name: SceneName;
  /** x, y, z and a random number for each grain. */
  position: Float32Array;
  /** Tone, warmth, size and base. */
  look: Float32Array;
}

/**
 * Scatter grains over the surfaces of a scene. Grains are ordered by height, then from left to
 * right, so a morph sends each grain to a similar place and the picture seems to flow.
 */
export function createCloud(name: SceneName, count: number): Cloud {
  seed(7 + sceneNames.indexOf(name) * 991);
  const surfaces = faces[name]();
  const total = surfaces.reduce((sum, [weight]) => sum + weight, 0);
  const pick = new Uint8Array(4096);
  for (let i = 0, n = 0, below = 0; i < pick.length; i++) {
    while (n < surfaces.length - 1 && (i / pick.length) * total > below + surfaces[n]![0])
      below += surfaces[n++]![0];
    pick[i] = n;
  }

  const raw = new Float32Array(count * 8);
  const keys = new Uint16Array(count);
  for (let i = 0; i < count;) {
    const grain = surfaces[pick[Math.floor(rnd() * pick.length)]!]![1]();
    if (!grain) continue;
    raw.set(grain, i * 8);
    raw[i * 8 + 7] = rnd();
    const row = clamp(Math.floor((grain[1] + 1.35 + rnd() * 0.1) * 17), 0, 63);
    keys[i] = row * 256 + clamp(Math.floor((grain[0] + 1.6) * 80), 0, 255);
    i++;
  }

  const start = new Uint32Array(64 * 256 + 1);
  for (const key of keys) start[key + 1]!++;
  for (let i = 1; i < start.length; i++) start[i]! += start[i - 1]!;
  const position = new Float32Array(count * 4);
  const look = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const to = start[keys[i]!]!++ * 4;
    const from = i * 8;
    position.set([raw[from]!, raw[from + 1]!, raw[from + 2]!, raw[from + 7]!], to);
    look.set(raw.subarray(from + 3, from + 7), to);
  }
  return { name, position, look };
}
