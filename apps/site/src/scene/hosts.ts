/* Four places Tupa can live, each made of the same points, each with the same lit door. */
import { clamp, lerp, seeded, step } from './math';

export const HOST_POINTS = { cols: 640, rows: 420 };
type V3 = [number, number, number];
/** [position, tone, warmth, size, solid] */
type Point = [V3, number, number, number, number];
type Face = [number, () => Point | null];
export type HostShape = { index: number; pos: Float32Array; look: Float32Array };

const inArch = (x: number, y: number, r: number, spring: number, base: number) =>
  Math.abs(x) < r && y > base && y < spring + Math.sqrt(Math.max(0, r * r - x * x));
const mod = (x: number, m = 1) => ((x % m) + m) % m;
const SIDE = { front: 0.42, right: 0.2, left: 0.6, top: 0.86, back: 0.12 };

const make = (rnd: () => number) => {
  type Paint = (u: number, v: number, w: number, h: number) => [number, number, number?] | null;
  const r = () => rnd() * 2 - 1;
  /** A box with softened edges. `front` paints the face towards the viewer. */
  const box = (c: V3, s: V3, front?: Paint, top?: Paint, lift = 0): Face[] => {
    const [w, h, d] = s;
    const side = (
      area: number,
      at: (u: number, v: number) => V3,
      tone: number,
      paint?: Paint,
      pw = 1,
      ph = 1,
    ): Face => [
      area,
      () => {
        const u = r();
        const v = r();
        const edge = Math.min((1 - Math.abs(u)) * pw, (1 - Math.abs(v)) * ph);
        const found = paint?.(u * pw, v * ph, pw, ph);
        if (paint && !found) return null;
        const [t, warm, size] = found ?? [tone, 0];
        return [
          at(u, v),
          t + lift + (edge < 0.012 ? 0.2 : 0) + v * ph * 0.04,
          warm,
          size ?? 0.8,
          1,
        ];
      },
    ];
    const [cx, cy, cz] = c;
    return [
      side(w * h * 4, (u, v) => [cx + u * w, cy + v * h, cz + d], SIDE.front, front, w, h),
      side(d * h * 4, (u, v) => [cx + w, cy + v * h, cz + u * d], SIDE.right, undefined, d, h),
      side(d * h * 4, (u, v) => [cx - w, cy + v * h, cz + u * d], SIDE.left, undefined, d, h),
      side(w * h * 1.6, (u, v) => [cx + u * w, cy + v * h, cz - d], SIDE.back, undefined, w, h),
      side(w * d * 4, (u, v) => [cx + u * w, cy + h, cz + v * d], SIDE.top, top, w, d),
    ];
  };
  const door = (
    x: number,
    y: number,
    rad: number,
    tall: number,
  ): [number, number, number] | null => {
    if (inArch(x, y, rad, tall, 0)) {
      const inner = inArch(x, y, rad * 0.52, tall * 0.62, 0);
      return inner
        ? [1, 1, 0.7]
        : [0.1, 0.42 + 0.3 * step(rad * 1.6, 0, Math.hypot(x, y - tall * 0.4)), 0.75];
    }
    if (inArch(x, y, rad + 0.022, tall, -0.01)) return [0.8, 0, 0.7];
    return null;
  };
  /** The ground: a soft shadow that thins out, and light falling out of the door. */
  const ground = (w: number, d: number, at: number, front: number, beam = 1.1): Face[] => [
    [
      3,
      () => {
        const a = rnd() * 6.283;
        const k = Math.sqrt(rnd()) * 1.55;
        if (rnd() > step(1.55, 0.6, k)) return null;
        const big = rnd();
        return [
          [Math.cos(a) * k * w, at, Math.sin(a) * k * d],
          0.5 + 0.4 * step(0.7, 1.5, k),
          0,
          0.6 + big * big * 1.1,
          0,
        ];
      },
    ],
    [
      beam,
      () => {
        const z = rnd();
        const x = r() * (0.1 + z * 0.34);
        if (rnd() > (1 - z) * step(1, 0.3, Math.abs(x) / (0.1 + z * 0.34))) return null;
        return [[x, at + 0.004, front + z * 0.95], 0.6, 0.86 - z * 0.4, 0.8 + rnd() * 0.5, 0];
      },
    ],
  ];

  const laptop = (): Face[] => {
    const lean = 0.2;
    const screen = (u: number, v: number, z = 0): V3 => [
      u,
      -0.52 + (v + 0.62) * Math.cos(lean) + z * Math.sin(lean),
      -0.42 - (v + 0.62) * Math.sin(lean) + z * Math.cos(lean),
    ];
    return [
      ...box([0, -0.58, 0.18], [1.0, 0.035, 0.62], undefined, (x, z) => {
        if (z > 0.2 && Math.abs(x) < 0.3) return [Math.abs(x) > 0.285 || z < 0.215 ? 0.5 : 0.72, 0];
        if (z < 0.12 && z > -0.5 && Math.abs(x) < 0.86) {
          const key = mod((x + 0.86) / 0.123 + Math.floor((z + 0.5) / 0.124) * 0.25) - 0.5;
          const line = mod((z + 0.5) / 0.124) - 0.5;
          return Math.abs(key) < 0.41 && Math.abs(line) < 0.38 ? [0.16, 0] : [0.7, 0];
        }
        return [0.84, 0];
      }),
      [
        5.4,
        () => {
          const u = r();
          const v = r() * 0.62;
          const frame = Math.abs(u) > 0.955 || Math.abs(v) > 0.577;
          const found = door(u, v + 0.577, 0.25, 0.44);
          const [tone, warm, size] = frame
            ? [0.62, 0, 0.8]
            : (found ?? [
                0.1 + 0.16 * step(-0.6, 0.6, v),
                0.12 * Math.exp(-Math.hypot(u, v + 0.3) * 2.6),
                0.75,
              ]);
          return [screen(u, v, 0.02), tone, warm, size, 1];
        },
      ],
      [0.6, () => [screen(rnd() > 0.5 ? 1 : -1, r() * 0.62, rnd() * 0.02), 0.35, 0, 0.8, 1]],
      [0.5, () => [screen(r(), 0.62, rnd() * 0.03 - 0.01), 0.92, 0, 0.8, 1]],
      ...ground(1.05, 0.85, -0.62, 0.84, 0),
    ];
  };
  const nas = (): Face[] => [
    ...box([0, -0.02, 0], [0.66, 0.62, 0.56], (x, y) => {
      if (y < -0.5)
        return [
          0.3 + (Math.hypot(x - 0.5, y + 0.56) < 0.024 ? 0.6 : 0),
          Math.hypot(x - 0.5, y + 0.56) < 0.018 ? 0.8 : 0,
        ];
      if (Math.abs(x) > 0.59 || y > 0.53) return [0.46, 0];
      const bay = (x + 0.59) / 0.295;
      const at = mod(bay) - 0.5;
      const index = Math.floor(bay);
      if (index === 1 || index === 2) {
        const found = door(x, y + 0.48, 0.2, 0.52);
        if (found) return found;
      }
      if (Math.abs(at) > 0.46) return [0.06, 0];
      if (y > 0.34 && y < 0.4 && Math.abs(at) < 0.3) return [0.08, 0];
      if (Math.hypot(at * 0.295, y - 0.46) < 0.016) return [0.9, 0.55];
      const vent =
        mod(y * 24) < 0.42 && Math.abs(at) < 0.32 && y < 0.26 && (index === 0 || index === 3);
      return [vent ? 0.14 : 0.32 + (at < -0.4 ? 0.2 : 0), 0];
    }),
    ...ground(0.95, 0.85, -0.65, 0.58),
  ];
  const rack = (): Face[] => {
    const units: Face[] = [];
    for (let i = 0; i < 6; i++) {
      const y = -0.63 + i * 0.295;
      units.push(
        ...box([0, y, 0], [0.52, 0.146, 0.48], (x, v) => {
          if (i < 2) {
            const found = door(x, y + v + 0.757, 0.15, 0.24);
            if (found) return found;
          }
          if (Math.abs(x) > 0.485) return [0.62, 0];
          if (Math.abs(v) > 0.128) return [0.04, 0];
          const led = mod((x + 0.44) / 0.052) - 0.5;
          if (x < -0.23 && Math.hypot(led * 0.052, v - 0.045) < 0.013)
            return [0.9, mod(i * 3 + Math.floor((x + 0.44) / 0.052), 4) < 2 ? 0.75 : 0.1];
          if (x > 0.02 && mod(x * 24) < 0.5 && Math.abs(v) < 0.07) return [0.06, 0];
          return [0.24, 0];
        }),
      );
    }
    for (const x of [-0.6, 0.6])
      for (const z of [-0.44, 0.44]) units.push(...box([x, 0.11, z], [0.028, 0.9, 0.028]));
    units.push(...box([0, 1.02, 0], [0.63, 0.022, 0.5]));
    units.push(...ground(0.9, 0.8, -0.79, 0.5));
    return units;
  };
  const cloud = (): Face[] => {
    const puffs: [number, number, number, number][] = [
      [-0.72, -0.2, 0, 0.36],
      [-0.32, 0.08, -0.05, 0.5],
      [0.22, 0.16, -0.08, 0.56],
      [0.74, -0.14, 0, 0.42],
      [0.02, -0.18, 0.16, 0.46],
      [-0.44, -0.22, 0.2, 0.34],
      [0.48, -0.2, 0.2, 0.36],
    ];
    const base = -0.5;
    return [
      ...puffs.map(([x, y, z, rad]): Face => [
        rad * rad * 9,
        () => {
          const cosine = r();
          const a = rnd() * 6.283;
          const flat = Math.sqrt(1 - cosine * cosine);
          const normal: V3 = [Math.cos(a) * flat, cosine, Math.sin(a) * flat];
          const p: V3 = [x + normal[0] * rad, y + normal[1] * rad, z + normal[2] * rad];
          if (p[1] < base) return null;
          for (const [ox, oy, oz, other] of puffs)
            if (other !== rad && Math.hypot(p[0] - ox, p[1] - oy, p[2] - oz) < other - 0.004)
              return null;
          if (p[2] > 0.2 && inArch(p[0], p[1], 0.17, base + 0.3, base)) return null;
          const shine = normal[1] * 0.36 - normal[0] * 0.2 + normal[2] * 0.1;
          const under = Math.exp(-Math.hypot(p[0], (p[1] - base) * 0.8, p[2] - 0.7) * 4.2);
          const edge = rnd() > 0.94 ? 1.5 : 0.8;
          return [p, clamp(0.56 + shine + (rnd() - 0.5) * 0.05, 0.1, 1), under * 0.5, edge, 1];
        },
      ]),
      [
        1.1,
        () => {
          const x = r() * 0.17;
          const y = rnd() * 0.47;
          const found = door(x, y, 0.17, 0.3);
          return found && [[x, base + y, 0.4], found[0], found[1], found[2], 1];
        },
      ],
      [
        0.4,
        () => {
          const a = Math.PI * rnd();
          const z = lerp(0.4, 0.64, rnd());
          const leg = rnd();
          return leg < 0.5
            ? [[Math.cos(a) * 0.17, base + 0.3 + Math.sin(a) * 0.17, z], 0.2, 0.4, 0.8, 1]
            : [[leg < 0.75 ? 0.17 : -0.17, base + rnd() * 0.3, z], 0.2, 0.45, 0.8, 1];
        },
      ],
      ...ground(1.0, 0.6, -0.52, 0.6),
    ];
  };
  return [laptop, nas, rack, cloud];
};

export const HOST_COUNT = 4;
export const hostShape = (index: number): HostShape => {
  const rnd = seeded(71 + index * 991);
  const list = make(rnd)[index]!();
  const count = HOST_POINTS.cols * HOST_POINTS.rows;
  const total = list.reduce((sum, face) => sum + face[0], 0);
  const pick = list.flatMap((face, i) =>
    Array.from({ length: Math.round((face[0] / total) * 4096) }, () => i),
  );
  const raw: Point[] = [];
  const keys = new Float64Array(count);
  while (raw.length < count) {
    const point = list[pick[Math.floor(rnd() * pick.length)]!]![1]();
    if (!point) continue;
    /* Points queue by height, then from left to right, so a change of shape flows. */
    const [[x, y]] = point;
    keys[raw.length] =
      Math.floor((y + 1.2) * 14 + rnd()) * 1e9 + Math.floor((x + 3) * 200) * 1e6 + raw.length;
    raw.push(point);
  }
  keys.sort();
  const pos = new Float32Array(count * 4);
  const look = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const [p, tone, warm, size, solid] = raw[keys[i]! % 1e6]!;
    pos.set([...p, rnd()], i * 4);
    look.set([tone, warm, size, solid], i * 4);
  }
  return { index, pos, look };
};
