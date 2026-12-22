import { clamp, fract, lerp, step } from './geometry';

/*
 * One light for every scene. The shapes only say what a surface is made of. Here each grain learns
 * how open its place is, whether something stands between it and the sky, and how much of a lamp or
 * the low sun reaches it. That is what makes six pictures look like one house.
 */

/** The room is cut into cubes of this size. */
const CELL = 0.036;
const [NX, NY, NZ] = [96, 80, 100] as const;
const [X0, Y0, Z0] = [(-NX / 2) * CELL, -1.16, (-NZ / 2) * CELL];
const CELLS = NX * NY * NZ;

/** Towards the light: from the upper right, a little in front. */
const SUN = [0.5, 0.72, 0.48] as const;
const STEPS = 22;

/** Averages over 2r + 1 cells along one axis, twice, so the edge of the blur is soft. */
const blur = (grid: Float32Array, radius: number) => {
  const line = new Float32Array(Math.max(NX, NY, NZ));
  const share = 1 / (2 * radius + 1);
  for (const [stride, length, a, countA, b, countB] of [
    [1, NX, NX, NY, NX * NY, NZ],
    [NX, NY, 1, NX, NX * NY, NZ],
    [NX * NY, NZ, 1, NX, NX, NY],
  ] as const) {
    for (let i = 0; i < countA; i++) {
      for (let j = 0; j < countB; j++) {
        const from = i * a + j * b;
        for (let pass = 0; pass < 2; pass++) {
          let sum = 0;
          for (let k = 0; k < length; k++) line[k] = grid[from + k * stride]!;
          for (let k = 0; k < radius; k++) sum += line[k]!;
          for (let k = 0; k < length; k++) {
            if (k + radius < length) sum += line[k + radius]!;
            if (k - radius > 0) sum -= line[k - radius - 1]!;
            grid[from + k * stride] = sum * share;
          }
        }
      }
    }
  }
};

const cell = (x: number, y: number, z: number) =>
  clamp(Math.floor((x - X0) / CELL), 0, NX - 1) +
  NX *
    (clamp(Math.floor((y - Y0) / CELL), 0, NY - 1) +
      NY * clamp(Math.floor((z - Z0) / CELL), 0, NZ - 1));

/** The value between the centers of the eight cells around a point. */
const between = (grid: Float32Array, x: number, y: number, z: number) => {
  const u = clamp((x - X0) / CELL - 0.5, 0, NX - 1.001);
  const v = clamp((y - Y0) / CELL - 0.5, 0, NY - 1.001);
  const w = clamp((z - Z0) / CELL - 0.5, 0, NZ - 1.001);
  const [i, j, k] = [Math.floor(u), Math.floor(v), Math.floor(w)];
  const at = i + NX * (j + NY * k);
  const row = (n: number) => lerp(grid[n]!, grid[n + 1]!, u - i);
  const slice = (n: number) => lerp(row(n), row(n + NX), v - j);
  return lerp(slice(at), slice(at + NX * NY), w - k);
};

/** Changes tone and warmth in `look`. Takes about a tenth of a second for half a million grains. */
export function light(position: Float32Array, look: Float32Array) {
  const count = position.length / 4;
  // A flat wall puts about this many grains into a cell.
  const full = (count / CELLS) * 9;
  const solid = new Float32Array(CELLS);
  const lamp = new Float32Array(CELLS);
  for (let i = 0; i < count * 4; i += 4) {
    if (look[i + 3]! < 0.4) continue;
    const at = cell(position[i]!, position[i + 1]!, position[i + 2]!);
    solid[at]! += 1 / full;
    lamp[at]! += step(0.55, 0.95, look[i + 1]!) / full;
  }
  for (let i = 0; i < CELLS; i++) {
    solid[i] = Math.min(1, solid[i]!);
    lamp[i] = Math.min(1, lamp[i]!);
  }
  const near = solid.slice();
  blur(near, 1);
  const wide = solid.slice();
  blur(wide, 4);
  blur(lamp, 5);

  for (let i = 0; i < count * 4; i += 4) {
    const [x, y, z] = [position[i]!, position[i + 1]!, position[i + 2]!];
    const [tone, warm] = [look[i]!, look[i + 1]!];
    // An edge has few neighbors and catches light. A corner has many and stays dark.
    const open = clamp((0.36 - between(near, x, y, z)) * 1.1, -0.16, 0.16);
    const sky = clamp((0.13 - between(wide, x, y, z)) * 1.7, -0.13, 0.08);
    let shadow = 0;
    if (look[i + 3]! > 0.1) {
      // A little noise in the start hides the cubes.
      let far = CELL * (1.7 + fract(position[i + 3]! * 313.7));
      for (let n = 0; n < STEPS && shadow < 1; n++, far += CELL * 1.25)
        shadow += solid[cell(x + SUN[0] * far, y + SUN[1] * far, z + SUN[2] * far)]! * 0.5;
      shadow = Math.min(1, shadow);
    }
    const cool = 1 - step(0.2, 0.7, warm);
    look[i] = clamp(tone + cool * (open + sky - 0.13 * shadow + 0.06), 0.02, 1);
    look[i + 1] = Math.max(warm, Math.min(0.5, warm + between(lamp, x, y, z) * 1.5 * cool));
  }
}
