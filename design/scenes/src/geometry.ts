/** Everything stands on this height. Scenes are about 2.9 wide and 2.6 tall around the origin. */
export const GROUND = -1;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const step = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Fraction that also works for negative numbers. */
export const fract = (x: number) => x - Math.floor(x);

/** Seeded, so a scene is the same on every device. */
let state = 7;
export const seed = (value: number) => {
  state = value;
};
export const rnd = () => {
  state = (state * 16807) % 2147483647;
  return state / 2147483647;
};
export const between = (a: number, b: number) => lerp(a, b, rnd());

/** One grain: position, tone (0 dark to 1 pale), warmth (0 to 1 glow), size, and how large the soft base under it is, usually 1. */
export type Grain = readonly [
  x: number,
  y: number,
  z: number,
  tone: number,
  warm: number,
  size: number,
  solid: number,
];
/** A surface: its share of the grains, and a function that places one grain or skips. */
export type Face = readonly [weight: number, place: () => Grain | null];

/** Walk along an arch from the left foot (0) to the right foot (1). */
export const archAt = (s: number, r: number, spring: number, base: number): [number, number] => {
  const h = spring - base;
  const half = Math.PI * r;
  const d = s * (2 * h + half);
  if (d < h) return [-r, base + d];
  if (d > h + half) return [r, base + (2 * h + half - d)];
  const a = Math.PI - (d - h) / r;
  return [r * Math.cos(a), spring + r * Math.sin(a)];
};
export const inArch = (x: number, y: number, r: number, spring: number) =>
  Math.abs(x) < r && y < spring + Math.sqrt(Math.max(0, r * r - x * x));

const hash = (a: number, b: number) => fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5);

/** The tone of one stone in a wall, with its joints. */
export const stone = (u: number, v: number, w: number, h: number, gap = 0.006) => {
  const row = Math.floor(v / h);
  const shift = (row % 2) * 0.5;
  const col = Math.floor(u / w + shift);
  const fu = (u / w + shift - col) * w;
  const fv = v - row * h;
  const seam = Math.min(fu, w - fu, fv, h - fv);
  return (
    (hash(row, col) - 0.5) * 0.15 + (seam < gap ? -0.2 : seam < gap * 2.2 && fv > h / 2 ? 0.13 : 0)
  );
};

/** Size and base for a surface that crumbles into fine grain where `keep` falls to 0. */
export const loose = (keep: number): [size: number, solid: number] => {
  const big = rnd();
  return [
    lerp(0.72, 1, keep) * (keep > 0.97 ? 1 : 0.7 + 0.5 * big * big),
    keep > 0.97 ? 1 : 0.92 * step(0.3, 0.97, keep),
  ];
};

/** Smooth value noise with several octaves, for terrain. */
const lattice = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [step(0, 1, x - i), step(0, 1, y - j)];
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};
export const noise = (x: number, y: number, octaves = 5) => {
  let sum = 0;
  let size = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += size * lattice(x, y);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
    size /= 2;
  }
  return sum;
};

/** The light on open water, from about -0.5 to 0.5: long ripples that grow towards the viewer. */
export const ripple = (x: number, z: number) =>
  noise(x * 3.4 + 7, z * 21 + 3 * noise(x * 1.7, z * 3, 2), 4) * 2 - 0.95;

/** Land is slow to compute, so it is sampled once on a grid, from -1.7 to 1.7 and -1.4 to 1.4. */
export const heights = (land: (x: number, z: number) => number) => {
  const [size, columns, rows] = [0.0125, 273, 225];
  const grid = new Float32Array(columns * rows);
  for (let i = 0; i < grid.length; i++)
    grid[i] = land(((i % columns) - 136) * size, (Math.floor(i / columns) - 112) * size);
  return (x: number, z: number) => {
    const u = clamp(x / size + 136, 0, columns - 1.01);
    const v = clamp(z / size + 112, 0, rows - 1.01);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const row = (n: number) => lerp(grid[n]!, grid[n + 1]!, u - i);
    return lerp(row(j * columns + i), row((j + 1) * columns + i), v - j);
  };
};
