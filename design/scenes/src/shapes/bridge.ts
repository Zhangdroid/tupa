import { archAt, type Face, inArch, lerp, loose, rnd, step, stone } from '../geometry';
const SPANS: [number, number][] = [
    [-0.98, 0.14],
    [-0.53, 0.18],
    [0, 0.23],
    [0.53, 0.18],
    [0.98, 0.14],
  ],
  WATER = -0.62,
  SPRING = -0.33,
  HALF = 0.2;
const bridgeZ = (x: number) => 0.3 * Math.sin(x * 1.5),
  bridgeTop = (x: number) => 0.02 + 0.3 * (1 - (x / 1.35) ** 2);
const spanAt = (x: number, y: number) => SPANS.find(([c, r]) => inArch(x - c, y, r, SPRING));
const bridgeFace = (): [number, number, number, number, number] | null => {
  const x = lerp(-1.44, 1.44, rnd()),
    y = lerp(WATER, 0.36, rnd()),
    top = bridgeTop(x);
  if (y > top || spanAt(x, y)) return null;
  const keep = step(1.44, 1.02, Math.abs(x));
  if (rnd() > keep) return null;
  let edge = 1,
    c0 = 0,
    r0 = 0;
  for (const [c, r] of SPANS) {
    const e = Math.hypot(x - c, Math.max(0, y - SPRING)) - r;
    if (e < edge) {
      edge = e;
      c0 = c;
      r0 = r;
    }
  }
  let t = 0.44 + 0.14 * step(-0.5, 0.3, y) - 0.14 * step(-0.42, WATER, y);
  if (edge < 0.05) {
    const a = y > SPRING ? Math.atan2(y - SPRING, x - c0) : 0,
      n = Math.PI / Math.round((Math.PI * r0) / 0.05),
      f =
        y > SPRING
          ? Math.abs(((((a / n) % 1) + 1) % 1) - 0.5)
          : Math.abs(((((y / 0.05) % 1) + 1) % 1) - 0.5);
    t += 0.12 + (f > 0.45 ? -0.24 : 0) + (edge < 0.008 ? 0.2 : 0);
  } else t += stone(x + 4, y + 4, 0.12, 0.052, 0.004);
  if (top - y < 0.045) t += top - y < 0.012 ? -0.2 : 0.24;
  const [size, solid] = loose(keep);
  return [x, y, t, size * 0.85, solid];
};
const vault = (): [number, number, number, number, number] => {
  const [c, r] = SPANS[Math.floor(rnd() * 5)]!,
    [dx, y] = archAt(rnd(), r, SPRING, WATER),
    k = rnd();
  return [
    c + dx,
    y,
    k,
    0.12,
    lerp(0.95, 0.32, Math.pow(k, 0.8)) + (Math.abs(((k * 6) % 1) - 0.5) > 0.45 ? -0.1 : 0),
  ];
};
const PEOPLE: [number, number][] = [
  [0.17, 0.115],
  [0.29, 0.13],
  [0.4, 0.09],
];
export const bridgeFaces = (): Face[] => [
  [
    7,
    () => {
      const f = bridgeFace();
      return f && [f[0], f[1], bridgeZ(f[0]) + HALF, f[2], 0, f[3], f[4]];
    },
  ],
  [
    3.4,
    () => {
      const [x, y, k, t, w] = vault();
      return [x, y, bridgeZ(x) - HALF + 2 * HALF * k, t, w, 0.7, 1];
    },
  ],
  [
    2.2,
    () => {
      const x = lerp(-1.44, 1.44, rnd()),
        k = rnd(),
        keep = step(1.44, 1.02, Math.abs(x));
      if (rnd() > keep) return null;
      const [size, solid] = loose(keep),
        wall = rnd() < 0.5,
        h = rnd(),
        post = Math.abs(((((x * 9) % 1) + 1) % 1) - 0.5) > 0.42;
      return wall
        ? [
            x,
            bridgeTop(x) + (post ? 0.066 : 0.048) * h,
            bridgeZ(x) + (k < 0.5 ? -HALF : HALF),
            0.66 + (h > 0.8 ? 0.2 : 0) + (post ? 0.1 : 0),
            0,
            size * 0.75,
            solid,
          ]
        : [
            x,
            bridgeTop(x) - 0.006,
            bridgeZ(x) + lerp(-HALF, HALF, k),
            0.5 + stone(x + 4, k * 0.4 + 4, 0.1, 0.08, 0.004) * 0.6,
            0,
            size * 0.8,
            solid,
          ];
    },
  ],
  /* Reflection: grains grow larger and sparser away from the bridge, broken into bands */
  [
    3.4,
    () => {
      const f = bridgeFace();
      if (!f) return null;
      const [x, y, t] = f,
        d = (y - WATER) * 0.85;
      if (rnd() > 0.95 - d * 1.05) return null;
      const band = Math.floor(d * 60);
      return [
        x + 0.045 * Math.sin(band * 2.4) * (0.2 + d * 1.6),
        WATER - d,
        bridgeZ(x) + HALF + 0.01,
        t * 0.72,
        0,
        (0.85 + d * 1.1) * (0.6 + 0.6 * rnd()),
        0,
      ];
    },
  ],
  [
    2.3,
    () => {
      const [c, r] = SPANS[Math.floor(rnd() * 5)]!,
        x = c + lerp(-r, r, rnd()),
        y = lerp(WATER, SPRING + r, rnd()),
        d = (y - WATER) * 0.85;
      if (!inArch(x - c, y, r, SPRING) || rnd() > 1 - d * 1.15) return null;
      const band = Math.floor(d * 60);
      return [
        x + 0.045 * Math.sin(band * 2.4) * (0.2 + d * 1.6),
        WATER - d,
        bridgeZ(x) + HALF,
        0.4,
        0.98 - d * 1.2,
        (0.8 + d) * (0.6 + 0.6 * rnd()),
        0,
      ];
    },
  ],
  [
    2,
    () => {
      const x = lerp(-1.5, 1.5, rnd()),
        z = lerp(-1.1, 1.15, rnd()),
        wave = Math.sin(z * 62 + Math.sin(x * 5) * 1.6 + Math.sin(x * 13) * 0.5),
        keep = step(1.5, 0.6, Math.abs(x)) * step(1.15, 0.25, z) * (wave > 0.15 ? 0.85 : 0.08);
      if (rnd() > keep) return null;
      return [
        x,
        WATER - 0.005,
        z,
        0.42 + 0.3 * step(0.2, 1, wave) * rnd(),
        0.6 * step(0.6, 0, Math.abs(x - 0.1)) * step(0.4, -0.5, z),
        0.6 + 0.9 * rnd() * rnd() + 0.4 * step(0.3, 1.1, z),
        0,
      ];
    },
  ],
  /* The sun behind the bridge: dense above, scattering below */
  [
    3,
    () => {
      const a = rnd() * 6.283,
        d = Math.sqrt(rnd()) * 0.52,
        y = 0.5 + Math.sin(a) * d,
        keep = step(-0.05, 0.62, y);
      if (rnd() > keep) return null;
      return [
        Math.cos(a) * d + 0.1,
        y,
        -1,
        0.6,
        lerp(0.4, 0.98, step(0, 1, y)),
        lerp(1.4, 0.7, keep),
        rnd() < step(0.3, 1, keep) ? 1 : 0,
      ];
    },
  ],
  [
    0.5,
    () => {
      const [x, h] = PEOPLE[Math.floor(rnd() * 3)]!,
        v = rnd(),
        a = rnd() * 6.283,
        head = v > 0.74;
      const rad = head
        ? h * 0.13 * Math.sqrt(Math.max(0, 1 - ((v - 0.87) / 0.13) ** 2))
        : h * lerp(0.19, 0.1, v / 0.74);
      return [
        x + Math.cos(a) * rad,
        bridgeTop(x) + v * h * 1.2,
        bridgeZ(x) + 0.08 + Math.sin(a) * rad,
        0.02,
        0,
        0.55,
        1,
      ];
    },
  ],
];
