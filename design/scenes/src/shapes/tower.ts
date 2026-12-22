import { type Face, GROUND, inArch, lerp, loose, rnd, step, stone } from '../geometry';
const TIERS = 5,
  tierY = (i: number) => GROUND + 0.1 + i * 0.335,
  tierW = (i: number) => 0.35 * (1 - 0.115 * i);
const turn = (x: number, z: number, side: number) =>
  [
    [x, z],
    [z, -x],
    [-x, -z],
    [-z, x],
  ][side]! as [number, number];
/** Two sides face the viewer, so they take most of the grains. */
const seenSide = () => {
  const at = rnd();
  return at < 0.45 ? 0 : at < 0.86 ? 3 : at < 0.94 ? 1 : 2;
};
const SIDE = [0.68, 0.4, 0.14, 0.32];
const roofAt = (i: number, u: number, v: number): [number, number] => {
  const eave = tierW(i) + 0.25,
    top = tierW(i + 1) * (i === TIERS - 1 ? 0.12 : 0.92),
    w = lerp(eave, top, v);
  return [
    w,
    tierY(i) + 0.2 + 0.15 * Math.pow(v, 1.7) + 0.085 * Math.pow(Math.abs(u), 5) * (1 - v) * (1 - v),
  ];
};
export const towerFaces = (): Face[] => {
  const faces: Face[] = [];
  for (let i = 0; i < TIERS; i++) {
    const w = tierW(i),
      y0 = tierY(i),
      bays = 5;
    faces.push([
      (1.5 * w) / 0.35,
      () => {
        const side = seenSide(),
          u = lerp(-1, 1, rnd()),
          v = rnd(),
          [x, z] = turn(u * w, w, side),
          bay = ((u + 1) * bays) / 2,
          cell = Math.abs((bay % 1) - 0.5),
          bars = Math.abs(((bay * 5) % 1) - 0.5);
        const door = i === 0 && inArch(u * w, y0 + v * 0.22, 0.062, y0 + 0.075),
          open = cell < 0.36 && v > 0.2 && v < 0.78,
          bar = open && (bars > 0.4 || Math.abs(v - 0.5) < 0.025),
          shade = 0.75 * step(0.55, 1, v);
        if (door) return [x, y0 + v * 0.22, z, 1, 1, 0.65, 1];
        if (open)
          return [
            x,
            y0 + v * 0.22,
            z,
            0.3,
            (bar ? 0.4 : 0.92) - 0.3 * shade - 0.12 * Math.abs(cell),
            0.65,
            1,
          ];
        return [
          x,
          y0 + v * 0.22,
          z,
          0.1 +
            SIDE[side]! * (0.62 - 0.3 * shade) +
            (cell > 0.455 ? 0.12 : 0) +
            (Math.abs(v - 0.17) < 0.03 ? 0.18 : 0),
          0.06,
          0.7,
          1,
        ];
      },
    ]);
    /* Railing */
    faces.push([
      (0.6 * w) / 0.35,
      () => {
        const side = seenSide(),
          u = lerp(-1, 1, rnd()),
          v = rnd(),
          k = w + 0.03,
          rail = v > 0.84 || (v > 0.4 && v < 0.5),
          post = Math.abs(((u * 13 + 50) % 1) - 0.5) > 0.4;
        if (!rail && !post) return null;
        const [x, z] = turn(u * k, k, side);
        return [x, y0 + v * 0.055, z, SIDE[side]! * 1.05 + 0.08, 0, 0.65, 1];
      },
    ]);
    /* Tiles: round ridges, with a row of end caps along the eave */
    faces.push([
      (3.6 * (w + 0.12)) / 0.47,
      () => {
        const side = seenSide(),
          u = lerp(-1, 1, rnd()),
          v = 1 - Math.sqrt(rnd()),
          [rw, y] = roofAt(i, u, v),
          [x, z] = turn(u * rw, rw, side),
          t = (((u * rw * 26 + 60) % 1) + 1) % 1,
          round = Math.sin(t * Math.PI),
          rows = Math.abs(((v * 9) % 1) - 0.5) > 0.42;
        const hip = 1 - Math.abs(u) < 0.03;
        return [
          x,
          y + 0.006 * round,
          z,
          SIDE[side]! * (0.5 + 0.42 * round + 0.22 * v) +
            (rows ? -0.06 : 0) +
            (v < 0.045 ? (round > 0.5 ? 0.34 : 0.05) : 0) +
            (hip ? 0.22 : 0),
          0,
          v < 0.045 || hip ? 0.6 : 0.78,
          1,
        ];
      },
    ]);
    /* Rafters under the eave, lit from inside */
    faces.push([
      (1.3 * (w + 0.12)) / 0.47,
      () => {
        const side = seenSide(),
          u = lerp(-1, 1, rnd()),
          v = rnd(),
          k = lerp(w, w + 0.24, v),
          [x, z] = turn(u * k, k, side),
          beam = Math.abs(((u * k * 20 + 60) % 1) - 0.5) > 0.27;
        return [
          x,
          lerp(y0 + 0.182, roofAt(i, u, 0)[1] - 0.026, v) - (beam ? 0.01 : 0),
          z,
          0.08,
          (beam ? 0.7 : 0.42) * (1 - v * 0.72),
          0.7,
          1,
        ];
      },
    ]);
  }
  const top = tierY(TIERS - 1) + 0.33;
  faces.push([
    0.4,
    () => {
      const v = rnd(),
        a = rnd() * 6.283,
        ring = Math.abs(((v * 9) % 1) - 0.5) < 0.2 && v < 0.78,
        rad = ring ? 0.042 * (1 - v * 0.55) : v > 0.95 ? 0.02 : 0.008;
      return [
        Math.cos(a) * rad,
        top + v * 0.42,
        Math.sin(a) * rad,
        0.38 + 0.38 * Math.cos(a),
        v > 0.94 ? 0.95 : 0,
        0.55,
        1,
      ];
    },
  ]);
  /* Three steps at the base */
  for (let n = 0; n < 3; n++) {
    const w = 0.56 - n * 0.055,
      y = GROUND + n * 0.034;
    faces.push([
      0.5,
      () => {
        const side = seenSide(),
          v = rnd(),
          u = lerp(-1, 1, rnd()),
          up = rnd() < 0.45,
          k = up ? lerp(w, n === 2 ? 0.34 : w - 0.055, v) : w,
          [x, z] = turn(u * k, k, side),
          lit = 0.5 * step(0.5, 0.36, k);
        return up
          ? [x, y + 0.034, z, 0.62 + 0.1 * SIDE[side]!, n === 2 ? lit : 0, 0.75, 1.4]
          : [x, y + v * 0.034, z, SIDE[side]! * 0.8 + (v > 0.85 ? 0.2 : 0), 0, 0.7, 1.4];
      },
    ]);
  }
  faces.push([
    2.6,
    () => {
      const a = rnd() * 6.283,
        d = 0.45 + 0.95 * rnd(),
        keep = step(1.3, 0.55, d);
      if (rnd() > keep) return null;
      const x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        path = Math.abs(x) < 0.085 + z * 0.07 && z > 0;
      const [size, solid] = loose(keep);
      return [
        x,
        GROUND,
        z,
        0.4 + stone(x + 5, z + 5, 0.13, 0.13, 0.005) * 0.7,
        path ? 0.85 * step(1.25, 0.45, z) : 0.1 * step(0.9, 0.5, d),
        size * 0.8,
        solid,
      ];
    },
  ]);
  return faces;
};
