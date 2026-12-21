import { between, clamp, type Face, fract, GROUND, lerp, loose, rnd, step } from '../geometry';

interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Vertical bays for each unit of width, and floors for each unit of height. */
  bays: number;
  floors: number;
  lit: number;
  tone: number;
  setback: boolean;
  id: number;
}

const FLOOR = GROUND + 0.02;
const random = (n: number) => fract(Math.sin(n * 91.17 + 4.3) * 43758.5453);

/** A grid of blocks with an avenue down the middle. The tall ones stand toward the back. */
const BUILDINGS: Building[] = (() => {
  const list: Building[] = [];
  const columns = [-1.26, -0.93, -0.61, -0.29, 0.29, 0.6, 0.92, 1.25];
  const rows = [-0.95, -0.55, -0.15, 0.25, 0.62];
  rows.forEach((z, row) =>
    columns.forEach((x, column) => {
      const id = row * 10 + column;
      const [a, b, c] = [random(id), random(id + 50), random(id + 90)];
      const middle = 1 - Math.abs(x) / 1.5;
      const front = row / (rows.length - 1);
      const h = lerp(1.75, 0.26, front ** 0.75) * (0.3 + 0.5 * a + 0.36 * middle);
      if (row === 4 && Math.abs(x) < 0.5) return;
      list.push({
        id,
        x: x + (b - 0.5) * 0.05,
        z: z + (c - 0.5) * 0.06,
        w: 0.1 + 0.035 * b,
        d: 0.1 + 0.05 * c,
        h,
        bays: 26 + 14 * c,
        floors: 17 + 8 * b,
        lit: 0.22 + 0.4 * a,
        tone: 0.8 + 0.4 * c,
        setback: h > 1 && b > 0.35,
      });
    }),
  );
  return list;
})();
const WEIGHTS = (() => {
  let sum = 0;
  return BUILDINGS.map(({ w, d, h }) => (sum += (w + d) * (h + 0.1)));
})();
const pick = () => {
  const at = rnd() * WEIGHTS.at(-1)!;
  return BUILDINGS[WEIGHTS.findIndex((sum) => sum >= at)]!;
};
const fade = (x: number) => step(1.5, 0.95, Math.abs(x));
const width = ({ setback }: Building, v: number) =>
  setback ? (v > 0.86 ? 0.5 : v > 0.66 ? 0.76 : 1) : 1;

const wall = (): ReturnType<Face[1]> => {
  const b = pick();
  const v = rnd();
  const u = between(-1, 1);
  const k = width(b, v);
  // Front and right are seen most, left sometimes, the back never.
  const side = rnd();
  const [px, pz, light] =
    side < 0.52
      ? [u * b.w * k, b.d * k, 0.3]
      : side < 0.78
        ? [b.w * k, u * b.d * k, 0.62]
        : [-b.w * k, u * b.d * k, 0.13];
  const keep = fade(b.x) * lerp(1, 0.72, step(0.8, 1, v) * (1 - fade(b.x)));
  if (rnd() > keep) return null;
  const along = (side < 0.52 ? u * b.w : u * b.d) * k;
  const bay = along * b.bays;
  const floor = v * b.h * b.floors;
  const inside =
    fract(bay) > 0.2 && fract(bay) < 0.84 && fract(floor) > 0.26 && fract(floor) < 0.78;
  const face = side < 0.52 ? 1 : side < 0.78 ? 2 : 3;
  const office = random(Math.floor(bay) * 7.3 + Math.floor(floor) * 3.1 + b.id * 13 + face);
  const on = inside && office < b.lit * (1.15 - 0.5 * v);
  const street = 0.5 * step(0.2, 0, v * b.h) * (Math.abs(b.x) < 0.45 ? 1 : 0.35);
  const tone = light * b.tone + 0.16 * v + (inside ? -0.12 : 0.03) + (v > 0.985 ? 0.25 : 0);
  const [size, solid] = loose(keep);
  return [
    b.x + px,
    FLOOR + v * b.h,
    b.z + pz,
    clamp(tone, 0.04, 1),
    on ? 0.55 + 0.45 * random(office * 99) : street,
    size * 0.62,
    solid,
  ];
};

export const cityFaces = (): Face[] => [
  [16, wall],
  // Roofs and the ledges of setbacks.
  [
    1.5,
    () => {
      const b = pick();
      if (rnd() > fade(b.x)) return null;
      const level = b.setback ? ([0.66, 0.86, 1] as const)[Math.floor(rnd() * 3)]! : 1;
      const k = width(b, level - 0.01);
      const y = FLOOR + level * b.h;
      return [b.x + between(-1, 1) * b.w * k, y, b.z + between(-1, 1) * b.d * k, 0.72, 0, 0.62, 1];
    },
  ],
  // Masts on the tallest towers.
  [
    0.22,
    () => {
      const b = pick();
      if (!b.setback || rnd() > fade(b.x)) return null;
      const v = rnd();
      return [b.x, FLOOR + b.h + v * 0.26, b.z, 0.35, v > 0.95 ? 0.9 : 0, 0.5, 1];
    },
  ],
  // The avenue: lamps, traffic and wet asphalt.
  [
    3.4,
    () => {
      const x = between(-1.5, 1.5);
      const z = between(-1.15, 1.3);
      const keep = fade(x) * step(1.3, 0.55, z);
      if (rnd() > keep) return null;
      const avenue = Math.abs(x) < 0.17;
      const lane = [-0.09, -0.035, 0.035, 0.09].some((at) => Math.abs(x - at) < 0.007);
      const cross = [-0.75, -0.35, 0.05, 0.44].some((at) => Math.abs(z - at) < 0.05);
      const cars = lane && fract(z * 9 + Math.floor(x * 40) * 0.37) < 0.5;
      const glow = avenue ? 0.36 + 0.3 * step(0.8, -1, z) : cross ? 0.3 : 0.08;
      const [size, solid] = loose(keep);
      return [
        x,
        GROUND,
        z,
        avenue ? 0.2 : 0.12,
        cars ? 1 : glow * (0.7 + 0.5 * rnd()),
        size * 0.8,
        solid,
      ];
    },
  ],
  // The sun setting at the end of the avenue.
  [
    2.4,
    () => {
      const a = rnd() * 6.283;
      const d = Math.sqrt(rnd()) * 0.5;
      const y = -0.1 + Math.sin(a) * d;
      const keep = step(-0.75, 0.1, y);
      if (rnd() > keep) return null;
      return [
        Math.cos(a) * d,
        y,
        -1.55,
        0.6,
        lerp(0.42, 0.98, step(-0.5, 0.35, y)),
        lerp(1.4, 0.75, keep),
        rnd() < keep ? 1 : 0,
      ];
    },
  ],
];
