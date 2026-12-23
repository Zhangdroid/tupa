import { clamp, lerp, rnd, seed, step } from '../geometry';

/** Where the opening of the arch is on the canvas, in CSS pixels. */
export interface ArchPlan {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Numbers for one grain, see `put`. */
export const STRIDE = 9;
/** How deep the arch is. */
const DEPTH = 44;
/** Grains for each square pixel. A large picture gets no more grains than a graphics chip draws with ease. */
export const densityOf = ({ width, height }: ArchPlan) => Math.min(1.5, 220_000 / (width * height));

/** How far the stone reaches around the opening: the arch itself, and what crumbles into the page. */
export const reachOf = (width: number) => {
  const wall = Math.min(42, width * 0.12);
  return { wall, fade: Math.min(120, width * 0.29) };
};

interface Arch {
  x: number;
  bottom: number;
  w: number;
  h: number;
}
const inside = (o: Arch, x: number, y: number, more = 0) => {
  const r = o.w / 2;
  const spring = o.bottom - o.h + r;
  const dx = Math.abs(x - o.x);
  return dx < r + more && (y >= spring || Math.hypot(dx, y - spring) < r + more);
};
const distance = (o: Arch, x: number, y: number) => {
  const r = o.w / 2;
  const spring = o.bottom - o.h + r;
  const dx = Math.abs(x - o.x);
  return y < spring ? Math.hypot(dx, y - spring) - r : Math.max(0, dx - r);
};
/** A point on the edge, from the left foot (0) to the right foot (1), and which way it looks. */
const edge = (o: Arch, s: number, r = o.w / 2): [x: number, y: number, facing: number] => {
  const leg = o.h - o.w / 2;
  const half = Math.PI * r;
  const d = s * (2 * leg + half);
  if (d < leg) return [o.x - r, o.bottom - d, 1];
  if (d > leg + half) return [o.x + r, o.bottom - (2 * leg + half - d), -1];
  const a = Math.PI - (d - leg) / r;
  return [o.x + r * Math.cos(a), o.bottom - leg - r * Math.sin(a), -Math.cos(a)];
};

const fract = (x: number) => x - Math.floor(x);
const hash = (a: number, b: number) => fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5);
const stone = (u: number, v: number) => {
  const [w, h] = [46, 22];
  const row = Math.floor(v / h);
  const shift = (Math.abs(row) % 2) * 0.5;
  const column = Math.floor(u / w + shift);
  const fu = (u / w + shift - column) * w;
  const fv = v - row * h;
  const seam = Math.min(fu, w - fu, fv, h - fv);
  return (hash(row, column) - 0.5) * 0.15 + (seam < 0.9 ? -0.17 : 0);
};

/**
 * Places the grains of a stone arch and of the heap that can fill it. Every grain inside has a rank
 * from 0 to 1, in the order in which a heap grows. Takes about half a second, so call it in a worker.
 */
export function buildHeap(plan: ArchPlan) {
  seed(11);
  const { x: left, y: top, width: w, height: h } = plan;
  const dense = densityOf(plan);
  const middle = left + w / 2;
  const bottom = top + h;
  const { wall, fade } = reachOf(w);
  let data = new Float32Array(1 << 22);
  let n = 0;
  /** `rank` is below 0 for stone. `strength` says how much of the light reaches a grain. */
  const put = (
    [x, y, z]: readonly [number, number, number],
    tone: number,
    { size = 1, facing = 0, strength = 0, rank = -1 } = {},
  ) => {
    if (n + STRIDE > data.length) {
      const larger = new Float32Array(data.length * 2);
      larger.set(data);
      data = larger;
    }
    data.set([x, y, z, rnd(), tone, size, facing, strength, rank], n);
    n += STRIDE;
  };
  const cover = (area: number, density: number, place: () => void) => {
    for (let i = Math.round(area * density * dense); i > 0; i--) place();
  };
  const room: Arch = { x: middle, bottom, w, h };
  const outer: Arch = { x: middle, bottom, w: w + wall * 2, h: h + wall };

  // The wall crumbles into the page, so the picture has no frame.
  const reach = w / 2 + wall + fade;
  cover(reach * 2 * (h + wall + fade), 1, () => {
    const x = middle + (rnd() * 2 - 1) * reach;
    const y = bottom - rnd() * (h + wall + fade);
    if (inside(outer, x, y)) return;
    const near = distance(outer, x, y);
    const keep = Math.pow(1 - clamp(near / fade), 1.5);
    if (rnd() > keep) return;
    const rim = 0.16 + (near < 1.5 ? 0.2 : 0) - (near > 13.6 ? 0.26 : 0);
    put([x, y, 0], 0.44 + (near < 15 ? rim : stone(x - middle + 5000, bottom - y)), {
      size: keep > 0.8 ? 1 : 0.54 + 0.2 * keep,
      strength: 0.1 * Math.exp(-near / 26) * step(bottom - h * 0.8, bottom, y),
    });
  });

  // The arch steps inward in four layers.
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const cut = (wall * i) / layers;
    const next = (wall * (i + 1)) / layers;
    const arch: Arch = { x: middle, bottom, w: outer.w - cut * 2, h: outer.h - cut };
    const [front, back] = [-9 * i, i === layers - 1 ? -DEPTH : -9 * (i + 1)];
    const length = 2 * (arch.h - arch.w / 2) + (Math.PI * arch.w) / 2;
    cover(length * (front - back), 1.2, () => {
      const k = rnd();
      const [x, y, facing] = edge(arch, rnd());
      put([x, y, lerp(front, back, k)], 0.26 - 0.08 * k, {
        facing: facing * 1.3,
        strength: (0.08 + 0.07 * i) * step(bottom - h, bottom, y),
      });
    });
    cover(length * (next - cut), 1.1, () => {
      const k = rnd();
      const [x, y, facing] = edge(arch, rnd(), arch.w / 2 - k * (next - cut));
      put([x, y, back], 0.4 - i * 0.05 + (k > 0.86 ? 0.26 : 0) - (k < 0.12 ? 0.14 : 0), {
        facing: facing * 0.4,
        strength: (0.06 + 0.06 * i) * step(bottom - h * 0.7, bottom, y),
      });
    });
  }

  const places: number[] = [];
  const heights: number[] = [];
  cover(w * h, 1.35, () => {
    const x = middle + (rnd() - 0.5) * w;
    const y = bottom - rnd() * h;
    if (!inside(room, x, y, 1)) return;
    places.push(x, y);
    const slope = Math.hypot(x - middle, 26) * 0.44;
    heights.push(bottom - y + slope + Math.sin(x * 0.045) * 2.2 + rnd() * 3);
  });
  const order = Uint32Array.from(heights.keys()).sort((a, b) => heights[a]! - heights[b]!);
  // They stay in the mixed order of their places, so that a slow device can leave out every second one.
  const ranks = new Float32Array(order.length);
  order.forEach((grain, i) => (ranks[grain] = (i + 0.5) / order.length));
  ranks.forEach((rank, i) =>
    put([places[i * 2]!, places[i * 2 + 1]!, -DEPTH], 0.1, { size: 0.95, strength: 1, rank }),
  );
  return { grains: data.slice(0, n), inside: ranks.length };
}
