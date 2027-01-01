import {
  between,
  clamp,
  type Face,
  GROUND,
  heights,
  lerp,
  loose,
  noise,
  rnd,
  step,
} from '../geometry';

/** Peaks: x, z, height, how wide it spreads. */
const PEAKS: [number, number, number, number][] = [
  [0.2, -0.36, 2.0, 1.05],
  [-0.3, -0.5, 1.36, 0.8],
  [-0.86, -0.7, 1.16, 0.8],
  [0.86, -0.66, 1.3, 0.78],
  [1.34, -0.4, 0.72, 0.6],
  [-1.34, -0.3, 0.66, 0.6],
];
const CABIN = { x: -0.4, z: 0.72, w: 0.12, d: 0.085, h: 0.095 };

/** Noise with sharp crests, as water and ice cut them. */
const crests = (x: number, y: number) => {
  let sum = 0;
  let size = 0.55;
  let above = 1;
  for (let i = 0; i < 5; i++) {
    const crest = (1 - Math.abs(2 * noise(x, y, 2) * 1.32 - 1)) ** 2;
    sum += size * crest * above;
    above = clamp(crest * 1.6);
    x = x * 2.1 + 11.3;
    y = y * 2.1 + 5.9;
    size *= 0.5;
  }
  return sum;
};

const terrain = (x: number, z: number) => {
  // Bend the sampling point, so ridges wander instead of running straight down.
  const bx = x + 0.22 * (noise(x * 2.2 + 3, z * 2.2, 3) - 0.45);
  const bz = z + 0.22 * (noise(x * 2.2, z * 2.2 + 8, 3) - 0.45);
  let top = 0;
  for (const [px, pz, h, spread] of PEAKS) {
    const [dx, dz] = [bx - px, bz - pz];
    const away = Math.hypot(dx, dz) / spread;
    // Four ridges lead up to each peak, with hollows between them.
    const ridge = Math.abs(Math.cos(Math.atan2(dz, dx) * 2 + px * 5));
    const fall = clamp(1 - away * lerp(1.12, 0.82, ridge));
    top = Math.max(top, h * fall ** 1.55);
  }
  const cut =
    (crests(x * 1.7 + 20, z * 1.7 + 3) - 0.42) * 0.62 * clamp(top * 1.1) * clamp(2.4 - top);
  const flat = step(0.36, 0.1, Math.hypot(x - CABIN.x, z - CABIN.z));
  return GROUND + lerp(Math.max(0, top + cut) + 0.05 * noise(x * 3, z * 3, 3), 0.05, flat);
};

let sampled: ReturnType<typeof heights> | undefined;
const height = (x: number, z: number) => (sampled ??= heights(terrain))(x, z);

const E = 0.0125;
const land = (): ReturnType<Face[1]> => {
  const x = between(-1.55, 1.55);
  const z = between(-1.25, 1.2);
  const y = height(x, z);
  const sx = (height(x + E, z) - y) / E;
  const sz = (height(x, z + E) - y) / E;
  // Steep faces cover more surface than their footprint, so they take more grains.
  const n = Math.hypot(1, sx, sz);
  // The far slopes are never seen.
  if (rnd() * 8 > n || sz > 1.6) return null;
  const keep = step(1.55, 1.05, Math.abs(x)) * step(1.2, 0.6, z);
  if (rnd() > keep) return null;
  // The low light comes from the right and leaves the left faces in shade.
  const light = clamp((sx * 0.72 + 0.3 - sz * 0.3) / n, -0.5, 1);
  const lift = y - GROUND;
  const snowline = 0.56 + 0.5 * (noise(x * 5, z * 5 + 5, 4) - 0.5);
  const snow = step(snowline - 0.05, snowline + 0.05, lift) * step(4.6, 2.6, Math.hypot(sx, sz));
  const rock = 0.2 + 0.3 * light + 0.2 * (noise(x * 15, y * 30, 3) - 0.45);
  const meadow = 0.4 + 0.12 * noise(x * 22, z * 22, 2);
  const low = lerp(meadow, rock, step(0.05, 0.3, lift));
  const tone = lerp(low, 0.78 + 0.34 * light, snow);
  // The low sun catches the high faces that look at it.
  const alpenglow = 0.34 * step(0.95, 1.9, lift) * step(0.3, 0.75, light) * snow;
  const lamp = 0.6 * Math.exp(-Math.hypot(x - CABIN.x, (z - CABIN.z - 0.14) * 0.8) * 9);
  const [size, solid] = loose(keep);
  return [x, y, z, clamp(tone, 0.04, 1), Math.max(alpenglow, lamp), size * 0.8, solid];
};

/** Conifers in loose groups below the rocks. */
const TREES = (() => {
  const trees: [number, number, number, number][] = [];
  for (let i = 0; trees.length < 190 && i < 6000; i++) {
    const a = (i * 0.61803) % 1;
    const b = (i * 0.75487) % 1;
    const x = lerp(-1.4, 1.4, a);
    const z = lerp(-0.15, 0.98, b);
    const y = height(x, z);
    if (y > GROUND + 0.36 || noise(x * 2.8 + 9, z * 2.8, 3) < 0.42) continue;
    if (Math.hypot(x - CABIN.x, z - CABIN.z) < 0.22) continue;
    // Leave the view to the cabin open.
    if (z > CABIN.z && Math.abs(x - CABIN.x) < 0.3) continue;
    if (Math.abs(x) > 1.05 && i % 3) continue;
    trees.push([x, y, z, 0.1 + 0.13 * ((i * 0.317) % 1)]);
  }
  return trees;
})();

export const mountainFaces = (): Face[] => [
  [13, land],
  [
    5,
    () => {
      const [x, y, z, h] = TREES[Math.floor(rnd() * TREES.length)]!;
      const v = Math.sqrt(rnd());
      // Branches hang in tiers, wide at the bottom of each.
      const tier = ((1 - v) * 6) % 1;
      const a = rnd() * 6.283;
      const r = h * 0.25 * v * (1.12 - 0.5 * tier) * (0.8 + 0.2 * Math.sqrt(rnd()));
      return [
        x + Math.cos(a) * r,
        y + (1 - v) * h - 0.05 * r,
        z + Math.sin(a) * r,
        0.42 + 0.3 * Math.max(0, Math.cos(a - 0.6)) - 0.14 * tier,
        0,
        0.55,
        0.6,
      ];
    },
  ],
  // The cabin: log walls with two lit windows, a roof with snow and a chimney.
  [
    0.6,
    () => {
      const front = rnd() < 0.6;
      const u = between(-1, 1);
      const v = rnd();
      const x = front ? u * CABIN.w : CABIN.w;
      const z = front ? CABIN.d : u * CABIN.d;
      const lit = front && Math.abs(Math.abs(u) - 0.45) < 0.2 && v > 0.3 && v < 0.76;
      const log = Math.abs(((v * 6) % 1) - 0.5) > 0.36 ? -0.1 : 0;
      return [
        CABIN.x + x,
        GROUND + 0.05 + v * CABIN.h,
        CABIN.z + z,
        (front ? 0.24 : 0.36) + log,
        lit ? 1 : 0.1,
        0.5,
        1,
      ];
    },
  ],
  [
    0.55,
    () => {
      const u = between(-1.2, 1.2);
      const v = rnd();
      const side = rnd() < 0.5 ? 1 : -1;
      return [
        CABIN.x + u * CABIN.w,
        GROUND + 0.05 + CABIN.h + 0.08 * v,
        CABIN.z + side * lerp(CABIN.d * 1.4, 0, v),
        0.84 + 0.1 * rnd(),
        0,
        0.55,
        1,
      ];
    },
  ],
  [
    0.06,
    () => {
      const v = rnd();
      const a = rnd() * 6.283;
      return [
        CABIN.x + 0.055 + Math.cos(a) * 0.014,
        GROUND + 0.05 + CABIN.h + 0.05 + v * 0.07,
        CABIN.z + 0.02 + Math.sin(a) * 0.014,
        v > 0.88 ? 0.9 : 0.2,
        0,
        0.5,
        1,
      ];
    },
  ],
  // The sun, half behind the ridge.
  [
    1.6,
    () => {
      const a = rnd() * 6.283;
      const d = Math.sqrt(rnd()) * 0.4;
      const y = 0.62 + Math.sin(a) * d;
      return [-0.62 + Math.cos(a) * d, y, -1.5, 0.6, lerp(0.5, 0.98, step(0.2, 1, y)), 0.75, 1];
    },
  ],
];
