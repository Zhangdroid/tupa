import { between, clamp, type Face, GROUND, lerp, loose, noise, rnd, step } from '../geometry';

/** Peaks: x, z, height, how wide it spreads. */
const PEAKS: [number, number, number, number][] = [
  [0.16, -0.42, 2.02, 1.12],
  [-0.62, -0.66, 1.42, 0.92],
  [0.92, -0.74, 1.24, 0.86],
  [-1.2, -0.3, 0.74, 0.66],
  [0.62, 0.16, 0.62, 0.62],
];
const CABIN = { x: -0.36, z: 0.7, w: 0.13, d: 0.09, h: 0.105 };

const terrain = (x: number, z: number) => {
  // Bend the sampling point, so ridges wander instead of running straight down.
  const bx = x + 0.16 * (noise(x * 2.4 + 3, z * 2.4, 3) - 0.45);
  const bz = z + 0.16 * (noise(x * 2.4, z * 2.4 + 8, 3) - 0.45);
  let top = 0;
  for (const [px, pz, h, spread] of PEAKS) {
    const [dx, dz] = [bx - px, bz - pz];
    const away = Math.hypot(dx, dz) / spread;
    const angle = Math.atan2(dz, dx);
    const ribs = 0.12 * Math.abs(Math.sin(angle * 3.5 + px * 9)) * clamp(away * 2.4) * (1 - away);
    top = Math.max(top, h * (clamp(1 - away) ** 1.22 - ribs));
  }
  const rough = (noise(x * 5.2 + 40, z * 5.2, 5) - 0.48) * 0.2 * clamp(top * 1.7 + 0.12);
  const flat = step(0.34, 0.08, Math.hypot(x - CABIN.x, z - CABIN.z));
  return GROUND + lerp(top + rough + 0.03 * noise(x * 3, z * 3, 3), 0.05, flat);
};

/** The terrain is slow to compute, so sample it once on a grid. */
const CELL = 0.0125;
const [COLUMNS, ROWS] = [270, 220];
let grid: Float32Array | undefined;
const height = (x: number, z: number) => {
  grid ??= Float32Array.from({ length: COLUMNS * ROWS }, (_, i) =>
    terrain(((i % COLUMNS) - COLUMNS / 2) * CELL, (Math.floor(i / COLUMNS) - ROWS / 2) * CELL),
  );
  const [u, v] = [x / CELL + COLUMNS / 2, z / CELL + ROWS / 2];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const at = (a: number, b: number) => grid![b * COLUMNS + a]!;
  return lerp(
    lerp(at(i, j), at(i + 1, j), u - i),
    lerp(at(i, j + 1), at(i + 1, j + 1), u - i),
    v - j,
  );
};

const E = CELL;
const land = (): ReturnType<Face[1]> => {
  const x = between(-1.55, 1.55);
  const z = between(-1.25, 1.2);
  const y = height(x, z);
  const sx = (height(x + E, z) - y) / E;
  const sz = (height(x, z + E) - y) / E;
  // Steep faces cover more surface than their footprint, so they take more grains.
  if (rnd() * 4.2 > Math.hypot(1, sx, sz)) return null;
  const keep = step(1.55, 0.95, Math.abs(x)) * step(1.2, 0.5, z) * lerp(0.75, 1, step(-1, -0.7, y));
  if (rnd() > keep) return null;
  const n = Math.hypot(1, sx, sz);
  // Light from the upper right, slightly in front.
  const light = clamp((-sx * 0.6 + 0.42 - sz * 0.38) / n, -0.4, 1);
  const lift = y - GROUND;
  const snowline = 0.86 + 0.4 * (noise(x * 6, z * 6 + 5, 4) - 0.5);
  const snow = step(snowline - 0.07, snowline + 0.05, lift) * step(5.4, 3.4, Math.hypot(sx, sz));
  const rock = 0.1 + 0.36 * Math.max(0, light) + 0.22 * (noise(x * 17, y * 26, 3) - 0.45);
  const tone = lerp(rock, 0.66 + 0.5 * light, snow);
  // The low sun catches the high faces that look at it.
  const alpenglow = 0.36 * step(1.25, 2, lift) * step(0.25, 0.75, light) * snow;
  const lamp = 0.72 * Math.exp(-Math.hypot(x - CABIN.x, (z - CABIN.z - 0.16) * 0.8) * 8);
  const [size, solid] = loose(keep);
  return [x, y, z, clamp(tone, 0.04, 1), Math.max(alpenglow, lamp), size * 0.82, solid];
};

/** Conifers in loose groups below the rocks. */
const TREES = (() => {
  const trees: [number, number, number, number][] = [];
  for (let i = 0; trees.length < 120 && i < 4000; i++) {
    const a = (i * 0.61803) % 1;
    const b = (i * 0.75487) % 1;
    const x = lerp(-1.35, 1.35, a);
    const z = lerp(-0.1, 1.0, b);
    const y = height(x, z);
    if (y > GROUND + 0.42 || noise(x * 3.2 + 9, z * 3.2, 3) < 0.44) continue;
    if (Math.hypot(x - CABIN.x, z - CABIN.z) < 0.24) continue;
    // Leave the view to the cabin open.
    if (z > CABIN.z && Math.abs(x - CABIN.x) < 0.3) continue;
    if (Math.abs(x) > 1.05 && i % 3) continue;
    trees.push([x, y, z, 0.12 + 0.11 * ((i * 0.317) % 1)]);
  }
  return trees;
})();

export const mountainFaces = (): Face[] => [
  [15, land],
  [
    2.6,
    () => {
      const [x, y, z, h] = TREES[Math.floor(rnd() * TREES.length)]!;
      const v = Math.sqrt(rnd());
      const layer = ((1 - v) * 4) % 1;
      const a = rnd() * 6.283;
      const r = h * 0.3 * v * (0.72 + 0.4 * (1 - layer));
      const lamp = 0.5 * Math.exp(-Math.hypot(x - CABIN.x, z - CABIN.z) * 5);
      return [
        x + Math.cos(a) * r,
        y + (1 - v) * h,
        z + Math.sin(a) * r,
        0.05 + 0.2 * Math.max(0, Math.cos(a - 0.6)) + 0.08 * layer,
        lamp * Math.max(0, Math.cos(a - Math.atan2(CABIN.z - z, CABIN.x - x))),
        0.62,
        1,
      ];
    },
  ],
  // The cabin: walls with a lit window, a roof with snow.
  [
    0.55,
    () => {
      const front = rnd() < 0.6;
      const u = between(-1, 1);
      const v = rnd();
      const x = front ? u * CABIN.w : CABIN.w;
      const z = front ? CABIN.d : u * CABIN.d;
      const lit = front && Math.abs(Math.abs(u) - 0.45) < 0.22 && v > 0.3 && v < 0.78;
      return [
        CABIN.x + x,
        GROUND + 0.055 + v * CABIN.h,
        CABIN.z + z,
        front ? 0.12 : 0.26,
        lit ? 1 : 0.14,
        0.55,
        1,
      ];
    },
  ],
  [
    0.5,
    () => {
      const u = between(-1.2, 1.2);
      const v = rnd();
      const side = rnd() < 0.5 ? 1 : -1;
      return [
        CABIN.x + u * CABIN.w,
        GROUND + 0.055 + CABIN.h + 0.075 * v,
        CABIN.z + side * lerp(CABIN.d * 1.4, 0, v),
        0.86 + 0.1 * rnd(),
        0,
        0.6,
        1,
      ];
    },
  ],
  // The sun, half behind the ridge.
  [
    1.7,
    () => {
      const a = rnd() * 6.283;
      const d = Math.sqrt(rnd()) * 0.4;
      const y = 0.5 + Math.sin(a) * d;
      const keep = step(0, 0.7, y);
      if (rnd() > keep) return null;
      const warm = lerp(0.42, 0.98, step(0.1, 0.9, y));
      return [
        -0.66 + Math.cos(a) * d,
        y,
        -1.5,
        0.6,
        warm,
        lerp(1.3, 0.7, keep),
        keep > 0.6 ? 1 : 0,
      ];
    },
  ],
];
