import { archAt, type Face, GROUND, inArch, lerp, loose, rnd, step, stone } from '../geometry';
const BACK = -1.7;
export const archFaces = (): Face[] => {
  const R = 0.62,
    r = 0.45,
    S = 0.12,
    inner = 0.17,
    innerS = -0.52;
  const glow = (x: number, y: number, z: number) =>
    Math.exp(-Math.hypot(x * 1.1, (y + 0.72) * 0.75, (z - BACK) * 0.62) * 1.5);
  /* The frame steps inward in layers */
  const steps: [number, number][] = [
    [0.62, 0.32],
    [0.585, 0.25],
    [0.545, 0.2],
    [0.5, 0.13],
    [0.45, 0.08],
  ];
  const faces: Face[] = [
    [
      8.4,
      () => {
        const x = lerp(-1.14, 1.14, rnd()),
          y = lerp(GROUND, 1.46, rnd());
        if (inArch(x, y, R, S)) return null;
        const keep =
          Math.pow(step(1.16, 0.62, Math.abs(x)) * step(1.48, 0.72, y), 0.8) *
          lerp(0.35, 1, step(GROUND, -0.45, y));
        if (rnd() > keep) return null;
        const near = Math.hypot(x, Math.max(0, y - S)) - R,
          ring = near < 0.13;
        let t = 0.5 + 0.1 * step(-0.4, 1.3, y) - 0.2 * Math.exp(-near * 9);
        if (ring) {
          const a = y > S ? Math.atan2(y - S, x) : 0,
            seam =
              y > S
                ? Math.abs(((((a / 0.1745) % 1) + 1) % 1) - 0.5) * 0.1745 * (R + near)
                : Math.abs(((((y / 0.12) % 1) + 1) % 1) - 0.5) * 0.12;
          const edge = y > S ? 0.087 * (R + near) - seam : 0.06 - seam;
          t +=
            0.09 + (edge < 0.006 ? -0.22 : 0) + (near > 0.121 ? 0.2 : 0) + (near < 0.01 ? 0.22 : 0);
        } else t += stone(x + 5, y + 5, 0.17, 0.085);
        const [size, solid] = loose(keep);
        return [x, y, 0.32, t, 0, size, solid];
      },
    ],
    [
      5.4,
      () => {
        const [x, y] = archAt(rnd(), r, S, GROUND),
          k = rnd(),
          z = lerp(0.08, BACK, k),
          at = (k * 8) % 1,
          rib = Math.abs(at - 0.5),
          g = glow(x, y, z) * 1.25;
        const tone =
          0.12 + 0.1 * (1 - k) + (rib > 0.44 ? 0.16 : 0) + stone(z + 5, y + 5, 0.2, 0.1) * 0.35;
        return [x, y, z, tone, g * (rib > 0.44 ? 1.12 : rib > 0.4 ? 0.82 : 1), 0.8, 1];
      },
    ],
    [
      3.6,
      () => {
        const x = lerp(-r, r, rnd()),
          y = lerp(GROUND, S + r, rnd());
        if (!inArch(x, y, r, S)) return null;
        if (inArch(x, y, inner, innerS)) return [x, y, BACK, 1, 1, 0.7, 1];
        const rim = inArch(x, y, inner + 0.03, innerS);
        return [x, y, BACK, 0.05, glow(x, y, BACK) * (rim ? 0.95 : 1.14), 0.7, 1];
      },
    ],
    [
      3.2,
      () => {
        const z = lerp(0.98, BACK, rnd()),
          w = z > 0.08 ? r + (z - 0.08) * 0.55 : r,
          x = lerp(-w, w, rnd()),
          keep = z > 0.08 ? step(0.98, 0.12, z) * step(w, w * 0.55, Math.abs(x)) : 1;
        if (rnd() > keep) return null;
        const [size, solid] = loose(keep),
          slab = stone(x + 5, z + 5, 0.16, 0.2, 0.005);
        return [
          x,
          GROUND,
          z,
          0.1 + 0.36 * step(0.1, 0.8, z) + slab * 0.4,
          glow(x * 0.8, GROUND + 0.2, z) * (1.32 + slab * 0.5),
          size,
          solid,
        ];
      },
    ],
  ];
  steps.forEach(([rad, z], i) => {
    const [next] = steps[i + 1] ?? [rad];
    faces.push([
      0.75,
      () => {
        const [x, y] = archAt(rnd(), rad, S, GROUND),
          k = rnd();
        return [
          x,
          y,
          lerp(i ? steps[i - 1]![1] : 0.32, z, k),
          0.22 - 0.1 * k + (x > 0.1 ? 0.2 : 0) + (y > S + rad * 0.6 ? -0.06 : 0),
          0.05 + i * 0.05,
          0.75,
          1,
        ];
      },
    ]);
    if (next !== rad)
      faces.push([
        0.75,
        () => {
          const k = rnd(),
            [x, y] = archAt(rnd(), lerp(rad, next, k), S, GROUND);
          return [
            x,
            y,
            z,
            0.38 - i * 0.05 + (k > 0.86 ? 0.3 : 0) - (k < 0.2 ? 0.14 : 0),
            glow(x, y, z) * 0.3 * i + (k > 0.86 ? 0.06 * i : 0),
            k > 0.86 ? 0.65 : 0.85,
            1,
          ];
        },
      ]);
  });
  return faces;
};
