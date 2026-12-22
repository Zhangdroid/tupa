import { between, clamp, type Face, fract, GROUND, lerp, loose, rnd, step } from '../geometry';

interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Windows for each unit of width, and floors for each unit of height. */
  bays: number;
  floors: number;
  lit: number;
  tone: number;
  /** 0 is a plain block, 1 steps back twice, 2 has ribs from the street to the roof. */
  kind: number;
  id: number;
}

const FLOOR = GROUND + 0.012;
const random = (n: number) => fract(Math.sin(n * 91.17 + 4.3) * 43758.5453);

/** Blocks with an avenue down the middle. The skyline rises towards the avenue and the back. */
const BUILDINGS: Building[] = (() => {
  const list: Building[] = [];
  const columns = [-1.12, -0.87, -0.61, -0.33, 0.33, 0.61, 0.88, 1.13];
  const rows = [-0.98, -0.6, -0.22, 0.14, 0.46];
  rows.forEach((z, row) =>
    columns.forEach((x, column) => {
      const id = row * 10 + column;
      const [a, b, c] = [random(id), random(id + 50), random(id + 90)];
      const middle = 1 - (Math.abs(x) - 0.33) / 1.1;
      const back = 1 - row / (rows.length - 1);
      const h = lerp(0.24, 1.72, back ** 0.85) * (0.34 + 0.36 * a + 0.42 * middle);
      list.push({
        id,
        x: x + (b - 0.5) * 0.04,
        z: z + (c - 0.5) * 0.05,
        w: 0.095 + 0.03 * b,
        d: 0.1 + 0.04 * c,
        h,
        bays: Math.round(34 + 16 * c),
        floors: Math.round(26 + 10 * b),
        lit: 0.16 + 0.34 * a,
        tone: 0.82 + 0.36 * c,
        kind: h > 0.95 && b > 0.3 ? 1 : c > 0.6 ? 2 : 0,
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
const LEDGES = [0.68, 0.87, 1] as const;
const width = ({ kind }: Building, v: number) =>
  kind === 1 ? (v > LEDGES[1] ? 0.5 : v > LEDGES[0] ? 0.76 : 1) : 1;

const wall = (): ReturnType<Face[1]> => {
  const b = pick();
  const v = rnd();
  const u = between(-1, 1);
  const k = width(b, v);
  // The front is seen most, then the side that faces the avenue. The back never is.
  const front = rnd() < 0.6;
  const inner = b.x < 0 ? 1 : -1;
  const side = rnd() < 0.8 ? inner : -inner;
  const along = (front ? u * b.w : u * b.d) * k;
  const bay = along * b.bays;
  const floor = v * b.h * b.floors;
  const [fx, fy] = [fract(bay), fract(floor)];
  const inside = fx > 0.22 && fx < 0.8 && fy > 0.28 && fy < 0.78 && v < 0.97 && v * b.h > 0.03;
  const office = random(
    Math.floor(bay) * 7.3 + Math.floor(floor) * 3.1 + b.id * 13 + (front ? 1 : 2),
  );
  const on = inside && office < b.lit * (1 - 0.45 * v);
  const street = 0.42 * step(0.16, 0, v * b.h) * (front || side === inner ? 1 : 0.3);
  const rib = b.kind === 2 ? (fx < 0.16 ? 0.14 : 0) : fy < 0.14 ? 0.07 : 0;
  const tone =
    (front ? 0.42 : side > 0 ? 0.62 : 0.26) * b.tone +
    0.12 * v +
    (inside ? -0.15 : 0.02 + rib) +
    (v > 0.985 ? 0.22 : 0);
  return [
    b.x + (front ? along : side * b.w * k),
    FLOOR + v * b.h,
    b.z + (front ? b.d * k : along),
    clamp(tone, 0.04, 1),
    on ? 0.6 + 0.4 * random(office * 99) : street,
    0.55,
    1,
  ];
};

export const cityFaces = (): Face[] => [
  [17, wall],
  // Roofs, the ledges of setbacks, and what stands on them.
  [
    1.8,
    () => {
      const b = pick();
      const level = b.kind === 1 ? LEDGES[Math.floor(rnd() * 3)]! : 1;
      const k = width(b, level - 0.01);
      const y = FLOOR + level * b.h;
      const [u, v] = [between(-1, 1), between(-1, 1)];
      const edge = Math.max(Math.abs(u), Math.abs(v)) > 0.9;
      const box = level === 1 && b.kind !== 1 && Math.abs(u - 0.2) < 0.35 && Math.abs(v) < 0.4;
      return [
        b.x + u * b.w * k,
        y + (box ? 0.03 : edge ? 0.008 : 0),
        b.z + v * b.d * k,
        edge ? 0.8 : box ? 0.72 : 0.56,
        0,
        0.55,
        1,
      ];
    },
  ],
  // Masts on the tallest towers.
  [
    0.08,
    () => {
      const b = pick();
      if (b.kind !== 1) return null;
      const v = rnd();
      const a = rnd() * 6.283;
      const r = lerp(0.012, 0.003, v);
      return [
        b.x + Math.cos(a) * r,
        FLOOR + b.h + v * 0.24,
        b.z + Math.sin(a) * r,
        0.4,
        v > 0.94 ? 0.95 : 0,
        0.5,
        1,
      ];
    },
  ],
  // The streets: lamps along the avenue, traffic, and asphalt that holds their light.
  [
    2.4,
    () => {
      const x = between(-1.45, 1.45);
      const z = between(-1.15, 1.25);
      const keep = step(1.42, 1, Math.abs(x)) * step(1.25, 0.6, z);
      if (rnd() > keep) return null;
      const avenue = Math.abs(x) < 0.2;
      const lane = [-0.1, -0.045, 0.045, 0.1].some((at) => Math.abs(x - at) < 0.008);
      const cars = lane && z < 0.95 && fract(z * 11 + Math.floor(x * 40) * 0.37) < 0.42;
      const middle = avenue && Math.abs(x) < 0.004 && fract(z * 14) < 0.5;
      const glow = avenue ? 0.14 + 0.5 * step(0.7, -1, z) : 0.1 * step(0.6, 0.2, z);
      const [size, solid] = loose(keep);
      return [
        x,
        GROUND,
        z,
        middle ? 0.8 : avenue ? 0.26 : 0.32,
        cars ? 0.95 : glow,
        size * 0.7,
        solid,
      ];
    },
  ],
  // The sun setting at the end of the avenue.
  [
    1.8,
    () => {
      const a = rnd() * 6.283;
      const d = Math.sqrt(rnd()) * 0.5;
      const y = -0.05 + Math.sin(a) * d;
      return [Math.cos(a) * d, y, -1.55, 0.6, lerp(0.5, 0.98, step(-0.45, 0.4, y)), 0.75, 1];
    },
  ],
];
