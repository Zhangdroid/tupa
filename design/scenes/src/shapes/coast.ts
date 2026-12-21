import {
  between,
  clamp,
  type Face,
  fract,
  inArch,
  lerp,
  loose,
  noise,
  rnd,
  step,
  stone,
} from '../geometry';

const SEA = -0.74;
/** The lighthouse stands here, on top of the headland. */
const X = 0.3;
const Z = -0.12;
const BASE = -0.3;
const TOWER = 1.12;
const TOP = BASE + TOWER;
const radius = (v: number) => lerp(0.165, 0.1, v ** 0.8);

const cliff = (x: number, z: number) => {
  const away = Math.hypot((x - X - 0.16) / 1.06, (z - Z + 0.18) / 0.66);
  const edge = away + 0.34 * (noise(x * 3.1 + 5, z * 3.1, 4) - 0.47);
  const body = step(1, 0.7, edge) * (BASE - SEA + 0.14) - 0.14;
  const rough = 0.13 * (noise(x * 8, z * 8, 4) - 0.47) * step(1.05, 0.62, edge);
  const flat = step(0.42, 0.2, Math.hypot(x - X, z - Z));
  return SEA + lerp(body + rough, BASE - SEA, flat);
};

const E = 0.012;
export const coastFaces = (): Face[] => [
  [
    7.5,
    () => {
      const x = between(-1.05, 1.5);
      const z = between(-1, 0.75);
      const y = cliff(x, z);
      if (y < SEA - 0.02) return null;
      const sx = (cliff(x + E, z) - y) / E;
      const sz = (cliff(x, z + E) - y) / E;
      const n = Math.hypot(1, sx, sz);
      if (rnd() * 5 > n) return null;
      const keep = step(1.5, 1.02, x);
      if (rnd() > keep) return null;
      const light = clamp((sx * 0.45 + 0.5 - sz * 0.4) / n, 0, 1);
      const layers = 0.14 * (noise(x * 3, y * 34, 3) - 0.45);
      const grass = step(1.4, 0.5, Math.hypot(sx, sz)) * step(-0.46, -0.36, y);
      const tone = lerp(
        0.12 + 0.42 * light + layers,
        0.42 + 0.24 * noise(x * 26, z * 26, 2),
        grass,
      );
      const foam = step(0.05, 0.01, y - SEA);
      const lamp = 0.4 * Math.exp(-Math.hypot(x - X, z - Z - 0.2) * 5) * grass;
      const [size, solid] = loose(keep);
      return [x, y, z, Math.max(tone, foam * 0.95), lamp, size * 0.8, solid];
    },
  ],
  // The tower: plastered stone with two dark bands, a door and small windows.
  [
    4.4,
    () => {
      const v = rnd();
      const a = between(-Math.PI, Math.PI);
      const r = radius(v);
      const y = BASE + v * TOWER * 0.86;
      const band = (v > 0.3 && v < 0.46) || (v > 0.66 && v < 0.82);
      const light = 0.5 + 0.5 * Math.cos(a - 0.75);
      const face = a - Math.PI / 2 + 0.25;
      const window = [0.2, 0.52, 0.88].some(
        (at) => Math.abs(face * r) < 0.017 && Math.abs(v - at) < 0.022,
      );
      const door = inArch(face * r, y, 0.032, BASE + 0.075);
      const wall = lerp(0.3, 0.98, light) + stone(a * r + 5, y + 5, 0.07, 0.036, 0.003) * 0.5;
      return [
        X + Math.cos(a) * r,
        y,
        Z + Math.sin(a) * r,
        band ? 0.06 + 0.22 * light : wall,
        door || window ? 0.96 : 0,
        0.62,
        1,
      ];
    },
  ],
  // The gallery with its railing.
  [
    0.8,
    () => {
      const a = rnd() * 6.283;
      const y = BASE + TOWER * 0.86;
      const kind = rnd();
      if (kind < 0.55) {
        const r = Math.sqrt(rnd()) * 0.155;
        const under = rnd() < 0.5;
        return [
          X + Math.cos(a) * r,
          y + (under ? 0 : 0.022),
          Z + Math.sin(a) * r,
          under ? 0.08 : 0.5,
          under ? 0 : 0.6,
          0.6,
          1,
        ];
      }
      const v = rnd();
      const post = fract((a / 6.283) * 18) < 0.16;
      if (!post && v < 0.86) return null;
      return [
        X + Math.cos(a) * 0.155,
        y + 0.02 + v * 0.07,
        Z + Math.sin(a) * 0.155,
        0.12,
        0.2,
        0.5,
        1,
      ];
    },
  ],
  // The lantern room and its dome.
  [
    1.3,
    () => {
      const v = rnd();
      const a = rnd() * 6.283;
      const bar = fract((a / 6.283) * 10) < 0.09 || v < 0.05 || v > 0.95;
      const y = BASE + TOWER * 0.86 + 0.022 + v * 0.13;
      return [X + Math.cos(a) * 0.082, y, Z + Math.sin(a) * 0.082, 0.1, bar ? 0.3 : 1, 0.7, 1];
    },
  ],
  [
    0.6,
    () => {
      const v = rnd();
      const a = rnd() * 6.283;
      const r = v > 0.86 ? 0.007 : 0.1 * Math.sqrt(Math.max(0, 1 - (v / 0.86) ** 2));
      const y = BASE + TOWER * 0.86 + 0.15 + v * 0.13;
      return [
        X + Math.cos(a) * r,
        y,
        Z + Math.sin(a) * r,
        0.12 + 0.4 * Math.max(0, Math.cos(a - 0.75)),
        0,
        0.6,
        1,
      ];
    },
  ],
  // The beams: dense at the lamp, scattering as they reach out.
  [
    3.6,
    () => {
      const d = rnd() ** 0.8;
      const side = rnd() < 0.68 ? -1 : 1;
      const spread = 0.025 + d * 0.2;
      const across = (rnd() + rnd() + rnd()) / 1.5 - 1;
      if (rnd() > (1 - d) ** 1.2) return null;
      const reach = 0.1 + d * (side < 0 ? 1.6 : 1.0);
      return [
        X + side * reach,
        TOP - 0.05 + across * spread + d * 0.11,
        Z + d * 0.35 + (rnd() - 0.5) * spread,
        0.8,
        lerp(1, 0.42, d),
        lerp(0.6, 1.5, d) * (0.55 + 0.6 * rnd()),
        0,
      ];
    },
  ],
  // Keeper's cottage.
  [
    0.8,
    () => {
      const [cx, cz, w, d, h] = [X + 0.42, Z + 0.06, 0.15, 0.09, 0.1];
      const u = between(-1, 1);
      const v = rnd();
      const part = rnd();
      if (part < 0.4) {
        const lit = Math.abs(Math.abs(u) - 0.5) < 0.17 && v > 0.32 && v < 0.75;
        return [cx + u * w, BASE + v * h, cz + d, 0.78, lit ? 1 : 0.04, 0.55, 1];
      }
      if (part < 0.55) return [cx - w, BASE + v * h, cz + u * d, 0.34, 0.12, 0.55, 1];
      const side = rnd() < 0.6 ? 1 : -1;
      return [
        cx + u * w * 1.12,
        BASE + h + v * 0.075,
        cz + side * lerp(d * 1.25, 0, v),
        side > 0 ? 0.24 : 0.12,
        0,
        0.6,
        1,
      ];
    },
  ],
  // The sea, with the lamp on it.
  [
    6,
    () => {
      const x = between(-1.55, 1.55);
      const z = between(-1.3, 1.25);
      if (cliff(x, z) > SEA) return null;
      const wave = Math.sin(z * 46 + Math.sin(x * 4 + z * 3) * 2 + Math.sin(x * 11) * 0.6);
      const shore = step(-0.12, -0.02, cliff(x, z) - SEA);
      const keep =
        step(1.55, 0.7, Math.abs(x)) * step(1.25, 0.3, z) * (wave > 0 ? 0.92 : 0.34 + 0.5 * shore);
      if (rnd() > keep) return null;
      const path = Math.exp(-(((x + 0.42 + z * 0.12) / 0.2) ** 2)) * step(-0.9, 0.4, z);
      return [
        x,
        SEA + 0.012 * wave,
        z,
        clamp(0.24 + 0.3 * step(0, 1, wave) * rnd() + 0.7 * shore * rnd(), 0, 1),
        wave > 0.1 ? 0.75 * path : 0.1 * path,
        0.6 + 0.6 * rnd() * rnd() + 0.5 * step(0.3, 1.2, z),
        rnd() < step(0.35, 0.8, keep) ? 1 : 0,
      ];
    },
  ],
];
