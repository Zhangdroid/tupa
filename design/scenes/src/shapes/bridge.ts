import {
  archAt,
  between,
  clamp,
  type Face,
  fract,
  inArch,
  lerp,
  loose,
  ripple,
  rnd,
  step,
  stone,
} from '../geometry';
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
/** The tone of the wall, or nothing where it is open. */
const wall = (x: number, y: number) => {
  const top = bridgeTop(x);
  if (y > top || spanAt(x, y)) return undefined;
  let [edge, c0, r0] = [1, 0, 0];
  for (const [c, r] of SPANS) {
    const e = Math.hypot(x - c, Math.max(0, y - SPRING)) - r;
    if (e < edge) [edge, c0, r0] = [e, c, r];
  }
  let t = 0.46 + 0.12 * step(-0.5, 0.3, y) - 0.12 * step(-0.42, WATER, y);
  if (edge < 0.05) {
    // The stones around an arch stand like the rays of a fan.
    const a = y > SPRING ? Math.atan2(y - SPRING, x - c0) : 0;
    const n = Math.PI / Math.round((Math.PI * r0) / 0.05);
    const f = Math.abs(fract(y > SPRING ? a / n : y / 0.05) - 0.5);
    t += 0.1 + (f > 0.45 ? -0.22 : 0) + (edge < 0.008 ? 0.2 : 0);
  } else t += stone(x + 4, y + 4, 0.12, 0.052, 0.004);
  if (top - y < 0.045) t += top - y < 0.012 ? -0.2 : 0.2;
  return t;
};
const ends = (x: number) => step(1.44, 1.1, Math.abs(x));
const SUN = { x: 0.12, y: 0.52, r: 0.5 };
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
    4.4,
    () => {
      const x = between(-1.44, 1.44);
      const y = between(WATER, 0.36);
      const tone = wall(x, y);
      if (tone === undefined) return null;
      const keep = ends(x);
      if (rnd() > keep) return null;
      const [size, solid] = loose(keep);
      return [x, y, bridgeZ(x) + HALF, tone, 0, size * 0.75, solid];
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
        keep = ends(x);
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
  // The river. Each grain looks up what stands above it: the wall, an open arch, the sun or the sky.
  [
    5,
    () => {
      const x = between(-1.55, 1.55);
      const z = between(-1.3, 1.5);
      const keep = step(1, 0.62, Math.hypot(x / 1.55, (z - 0.05) / 1.42));
      if (rnd() > keep) return null;
      const wave = ripple(x, z);
      const edge = bridgeZ(x) + HALF;
      const front = z - edge;
      let [tone, warm] = [0.56, 0];
      if (front > 0) {
        const up = WATER + front * 0.86 + wave * 0.05;
        const over = x - front * 0.36 + wave * 0.05;
        const stones = wall(over, up);
        const far = step(0, 1.1, front);
        if (stones !== undefined) tone = lerp(stones - 0.14, 0.42, far);
        else if (up < bridgeTop(over)) warm = lerp(0.84, 0.5, step(WATER, 0, up));
        else if (Math.hypot(over - SUN.x, up - SUN.y) < SUN.r) warm = 0.62;
      } else if (front > -2 * HALF) {
        if (spanAt(x, SPRING)) warm = 0.7;
        else tone = 0.14;
      } else {
        warm = 0.5 * Math.exp(-(((x - SUN.x) / 0.4) ** 2));
      }
      const [size, solid] = loose(keep);
      return [
        x,
        WATER - 0.004,
        z,
        clamp(tone + wave * 0.34, 0.04, 1),
        clamp(warm * (1 + wave * 0.7), 0, 1),
        size * 0.75,
        solid,
      ];
    },
  ],
  // The sun behind the bridge.
  [
    1.6,
    () => {
      const a = rnd() * 6.283,
        d = Math.sqrt(rnd()) * SUN.r,
        y = SUN.y + Math.sin(a) * d;
      return [Math.cos(a) * d + SUN.x, y, -1, 0.6, lerp(0.5, 0.98, step(0, 1, y)), 0.75, 1];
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
