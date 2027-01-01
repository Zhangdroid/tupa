/* The wall of memories and the arch in it. Units: the arch is 1.24 wide, the ground is at -1. */
import { lerp, seeded, step } from './math';

export const GROUND = -1;
export const WALL = 0.32;
export const BACK = -1.7;
export const SPRING = 0.12;
export const RADIUS = 0.62;
export const RING = 0.13;
export const BRICK = { w: 0.32, h: 0.2 };
export const MEMORIES = 16;
export const POINTS = { cols: 1024, rows: 640 };
/** The first rows belong to bricks and are only needed while the wall is being built. */
export const BRICK_ROWS = 230;

export type Brick = { x: number; y: number; order: number; memory: number; tone: number };
/** [x, y, z, tone, warmth, size, solid] */
type Point = [number, number, number, number, number, number, number];
type Face = [weight: number, sample: () => Point | null];
export type ArchData = { home: Float32Array; look: Float32Array; from: Float32Array };

const inArch = (x: number, y: number, r: number, spring: number) =>
  Math.abs(x) < r && y < spring + Math.sqrt(Math.max(0, r * r - x * x));

export const wallBricks = (): Brick[] => {
  const random = seeded(41);
  const bricks: Brick[] = [];
  for (let row = 0; row < 15; row++) {
    const y = GROUND + (row + 0.5) * BRICK.h;
    for (let col = -8; col <= 8; col++) {
      const x = (col + (row % 2) * 0.5) * BRICK.w;
      if (Math.abs(x) > 2.5) continue;
      const nearX = Math.max(0, Math.abs(x) - BRICK.w / 2);
      const farX = Math.abs(x) + BRICK.w / 2;
      const hidden = inArch(farX, y + BRICK.h / 2, RADIUS + 0.02, SPRING);
      if (hidden || (nearX === 0 && y < SPRING + RADIUS - 0.1)) continue;
      /* The same picture never comes twice close together. */
      const near = bricks.filter((b) => Math.hypot(b.x - x, (b.y - y) * 1.5) < BRICK.w * 2.4);
      let memory = Math.floor(random() * MEMORIES);
      while (near.some((b) => b.memory === memory)) memory = (memory + 5) % MEMORIES;
      const order = (row / 14) * 0.86 + random() * 0.14;
      bricks.push({ x, y, order, memory, tone: random() });
    }
  }
  return bricks;
};

/** Walks the outline of an arch: s runs from the left foot (0) to the right foot (1). */
const outline = (s: number, r: number, spring: number): [number, number] => {
  const h = spring - GROUND;
  const half = Math.PI * r;
  const d = s * (2 * h + half);
  if (d < h) return [-r, GROUND + d];
  if (d > h + half) return [r, GROUND + (2 * h + half - d)];
  const a = Math.PI - (d - h) / r;
  return [r * Math.cos(a), spring + r * Math.sin(a)];
};

const hash = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5;
  return v - Math.floor(v);
};
const mod = (x: number, m: number) => ((x % m) + m) % m;
const stone = (u: number, v: number, w: number, h: number, gap = 0.005) => {
  const row = Math.floor(v / h);
  const at = u / w + mod(row, 2) * 0.5;
  const fu = (at - Math.floor(at)) * w;
  const fv = v - row * h;
  const seam = Math.min(fu, w - fu, fv, h - fv);
  const edge = seam < gap ? -0.2 : seam < gap * 2.2 && fv > h / 2 ? 0.13 : 0;
  return (hash(row, Math.floor(at)) - 0.5) * 0.15 + edge;
};

const faces = (rnd: () => number): Face[] => {
  const r = 0.45;
  const inner = 0.17;
  const innerSpring = -0.52;
  const glow = (x: number, y: number, z: number) =>
    Math.exp(-Math.hypot(x * 1.1, (y + 0.72) * 0.75, (z - BACK) * 0.62) * 1.5);
  const steps = [
    { r: 0.62, z: WALL + 0.035 },
    { r: 0.585, z: 0.25 },
    { r: 0.545, z: 0.2 },
    { r: 0.5, z: 0.13 },
    { r: 0.45, z: 0.08 },
  ];
  const list: Face[] = [
    /* The ring of wedge stones around the opening */
    [
      3.1,
      () => {
        const k = rnd();
        const [x, y] = outline(rnd(), RADIUS + RING * k, SPRING);
        const curved = y > SPRING;
        const near = RING * k;
        const angle = Math.atan2(y - SPRING, x) / 0.1745;
        const seam = curved
          ? (0.5 - Math.abs(mod(angle, 1) - 0.5)) * 0.1745 * (RADIUS + near)
          : (0.5 - Math.abs(mod((y - SPRING) / 0.13, 1) - 0.5)) * 0.13;
        const wedge = curved ? hash(Math.floor(angle), 3) : hash(Math.floor(y / 0.13), x);
        let tone = 0.5 + (wedge - 0.5) * 0.12 + 0.12 * step(-0.4, 0.8, y);
        if (seam < 0.005) tone -= 0.26;
        else if (seam < 0.011) tone += 0.1;
        if (k > 0.93) tone += 0.2;
        if (k < 0.07) tone += 0.24;
        return [x, y, WALL + 0.035, tone, 0.02 + 0.07 * step(0.3, 0, k), 0.8, 1];
      },
    ],
    [
      0.5,
      () => {
        const [x, y] = outline(rnd(), RADIUS + RING, SPRING);
        return [x, y, lerp(WALL - 0.02, WALL + 0.035, rnd()), 0.16, 0, 0.8, 1];
      },
    ],
    /* The passage */
    [
      5.4,
      () => {
        const [x, y] = outline(rnd(), r, SPRING);
        const k = rnd();
        const z = lerp(0.08, BACK, k);
        const rib = Math.abs(((k * 8) % 1) - 0.5);
        const lit = glow(x, y, z) * 1.25 * (rib > 0.44 ? 1.12 : rib > 0.4 ? 0.82 : 1);
        const tone = 0.12 + 0.1 * (1 - k) + (rib > 0.44 ? 0.16 : 0);
        return [x, y, z, tone + stone(z + 5, y + 5, 0.2, 0.1) * 0.35, lit, 0.8, 1];
      },
    ],
    /* The end wall and the lit door */
    [
      5.6,
      () => {
        const x = lerp(-r, r, rnd());
        const y = lerp(GROUND, SPRING + r, rnd());
        if (!inArch(x, y, r, SPRING)) return null;
        if (inArch(x, y, inner, innerSpring)) return [x, y, BACK, 1, 1, 0.7, 1];
        const rim = inArch(x, y, inner + 0.03, innerSpring);
        return [x, y, BACK, 0.05, glow(x, y, BACK) * (rim ? 0.95 : 1.14), 0.7, 1];
      },
    ],
    /* The floor, where the light spills out and thins into dust */
    [
      3.4,
      () => {
        const z = lerp(0.9, BACK, Math.pow(rnd(), 0.6));
        const out = Math.max(0, z - 0.08);
        const w = r + out * 0.95;
        const x = lerp(-w, w, rnd());
        const keep = z > 0.08 ? step(0.9, 0.3, z) * step(w, w * 0.45, Math.abs(x)) : 1;
        if (rnd() > keep) return null;
        const slab = stone(x + 5, z + 5, 0.18, 0.22);
        const beam = step(w * 1.1, w * 0.3, Math.abs(x)) * 0.5;
        const warm = Math.max(glow(x * 0.8, GROUND + 0.2, z) * (1.32 + slab * 0.5), beam);
        if (z > 0.3 && rnd() > 0.12) return null;
        const big = rnd();
        const size = keep > 0.97 ? 0.9 : 0.6 + 0.9 * big * big;
        const tone = 0.1 + 0.2 * step(0.1, 0.8, z) + slab * 0.4;
        return [x, GROUND, z, tone, warm, size, rnd() < step(0.3, 0.9, keep) ? 1 : 0];
      },
    ],
  ];
  steps.forEach(({ r: rad, z }, i) => {
    const before = i ? steps[i - 1]!.z : WALL + 0.035;
    const next = steps[i + 1]?.r;
    list.push([
      0.7,
      () => {
        const [x, y] = outline(rnd(), rad, SPRING);
        const k = rnd();
        const tone = 0.22 - 0.1 * k + (x > 0.1 ? 0.2 : 0) + (y > SPRING + rad * 0.6 ? -0.06 : 0);
        return [x, y, lerp(before, z, k), tone, 0.05 + i * 0.05, 0.75, 1];
      },
    ]);
    if (next)
      list.push([
        0.75,
        () => {
          const k = rnd();
          const [x, y] = outline(rnd(), lerp(rad, next, k), SPRING);
          const bright = k > 0.86;
          const tone = 0.38 - i * 0.05 + (bright ? 0.3 : 0) - (k < 0.2 ? 0.14 : 0);
          const warm = glow(x, y, z) * 0.3 * i + (bright ? 0.06 * i : 0);
          return [x, y, z, tone, warm, bright ? 0.65 : 0.85, 1];
        },
      ]);
  });
  return list;
};

/** One smooth body: the ring, the steps and the ribbed passage, swept along the arch. */
export const archMesh = () => {
  const cut = 0.007;
  const corners: [r: number, z: number][] = [
    [0.75, 0.28], [0.75, 0.355], [0.585, 0.355], [0.585, 0.25], [0.545, 0.25],
    [0.545, 0.2], [0.5, 0.2], [0.5, 0.13], [0.45, 0.13],
  ]; // prettier-ignore
  const plain = corners.length;
  for (let z = -0.08; z > BACK + 0.12; z -= 0.235)
    corners.push([0.45, z], [0.428, z], [0.428, z - 0.05], [0.45, z - 0.05]);
  corners.push([0.45, BACK]);
  type Knot = { r: number; z: number; n: [number, number]; shade: number; part: number };
  const rows: [Knot, Knot][] = [];
  const direction = (i: number) => {
    const [a, b] = [corners[i]!, corners[i + 1]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { r: (b[0] - a[0]) / long, z: (b[1] - a[1]) / long, long };
  };
  /* At each corner: does the body stick out there (and get a soft edge), or fold in (and get dark)? */
  const outward = corners.map((_, i) => {
    if (i === 0 || i === corners.length - 1) return 0;
    const [a, b] = [direction(i - 1), direction(i)];
    return a.r * b.z - a.z * b.r > 0 ? 1 : -1;
  });
  for (let i = 0; i < corners.length - 1; i++) {
    const [r, z] = corners[i]!;
    const d = direction(i);
    const n: [number, number] = [d.z, -d.r];
    const part = i < plain - 1 ? i / 10 : 2;
    const from = outward[i]! > 0 ? cut : 0;
    const to = d.long - (outward[i + 1]! > 0 ? cut : 0);
    const shade = (at: number) => {
      const near = Math.min(outward[i]! < 0 ? at : 9, outward[i + 1]! < 0 ? d.long - at : 9);
      return 0.42 + 0.58 * step(0, 0.055, near);
    };
    const steps = [0, 0.12, 0.3, 0.7, 0.88, 1].map((k) => lerp(from, to, k));
    const knots = steps.map((at): Knot => ({
      r: r + d.r * at,
      z: z + d.z * at,
      n,
      shade: shade(at),
      part,
    }));
    if (outward[i]! > 0 && rows.length) rows.push([rows.at(-1)![1], knots[0]!]);
    knots.slice(1).forEach((knot, k) => rows.push([knots[k]!, knot]));
  }
  const legs = 6;
  const curve = 72;
  const stones = Math.PI / 17;
  const across = legs * 2 + curve;
  const vertices: number[] = [];
  const index: number[] = [];
  for (const pair of rows) {
    const first = vertices.length / 10;
    for (const knot of pair) {
      for (let i = 0; i <= across; i++) {
        let [x, y, nx, ny, at] = [0, 0, 0, 0, 0];
        if (i < legs || i > legs + curve) {
          const side = i < legs ? -1 : 1;
          y = lerp(GROUND, SPRING, (i < legs ? i : across - i) / legs);
          [x, nx, at] = [side * knot.r, side, (y - SPRING) / 0.125];
        } else {
          const angle = Math.PI * (1 - (i - legs) / curve);
          [nx, ny] = [Math.cos(angle), Math.sin(angle)];
          [x, y] = [nx * knot.r, SPRING + ny * knot.r];
          at = Math.min(angle, Math.PI - angle) / stones;
        }
        vertices.push(x, y, knot.z, nx * knot.n[0], ny * knot.n[0], knot.n[1]);
        vertices.push(at, 0, knot.shade, knot.part);
      }
    }
    for (let i = 0; i < across; i++) {
      const a = first + i;
      const b = a + across + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { vertices: new Float32Array(vertices), index: new Uint16Array(index) };
};

/** Every point knows the card it leaves from, so the wall is built out of the memories. */
export const archData = (): ArchData => {
  const rnd = seeded(977);
  const bricks = wallBricks();
  const byOrder = bricks.map((_, i) => i).sort((a, b) => bricks[a]!.order - bricks[b]!.order);
  const count = POINTS.cols * POINTS.rows;
  const home = new Float32Array(count * 4);
  const look = new Float32Array(count * 4);
  const from = new Float32Array(count * 4);
  const brickPoints = BRICK_ROWS * POINTS.cols;
  for (let i = 0; i < brickPoints; i++) {
    const index = i % bricks.length;
    const brick = bricks[index]!;
    const u = rnd() - 0.5;
    const v = rnd() - 0.5;
    home.set([brick.x + u * BRICK.w, brick.y + v * BRICK.h, WALL, rnd()], i * 4);
    look.set([0.42 + (brick.tone - 0.5) * 0.2, 0, 0.7 + rnd() * 0.5, 0], i * 4);
    from.set([index, u, v, 1], i * 4);
  }
  const list = faces(rnd);
  const total = list.reduce((sum, face) => sum + face[0], 0);
  const pick = list.flatMap((face, i) =>
    Array.from({ length: Math.round((face[0] / total) * 2048) }, () => i),
  );
  for (let i = brickPoints; i < count;) {
    const point = list[pick[Math.floor(rnd() * pick.length)]!]![1]();
    if (!point) continue;
    const [x, y, z, tone, warm, size, solid] = point;
    /* Low stones first, and the far end of the passage before the front. */
    const order = lerp((y - GROUND) / 2.9, 0.62 - 0.2 * step(BACK, WALL, z), z < 0 ? 0.7 : 0.1);
    const at = Math.floor(Math.min(0.99, order + rnd() * 0.08) * byOrder.length);
    home.set([x, y, z, rnd()], i * 4);
    look.set([tone, warm, size, solid], i * 4);
    from.set([byOrder[at]!, rnd() - 0.5, rnd() - 0.5, 0], i * 4);
    i++;
  }
  return { home, look, from };
};
