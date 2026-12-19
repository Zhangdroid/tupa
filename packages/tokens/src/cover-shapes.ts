// The drawing behind CoverArt: a place as layered land under a sky, with its
// code set large behind the far range. Pure functions that return paths and
// paints, so they can be tested and memoized; cover-art.tsx renders them.
import { mixColor, type CoverPalette, type SceneName, type Season, type SkyName } from './index';

export type CoverVariant = 'hero' | 'card' | 'mini';

/** A landmark in the city's middle ground. */
export type CoverLandmark = 'pagoda' | 'tree';

export type CoverInput = {
  readonly scene: SceneName;
  readonly seed: string;
  readonly sky: SkyName;
  readonly season: Season;
  readonly palette: CoverPalette;
  readonly variant: CoverVariant;
  /** Latitude of the place: auroras show on polar nights. */
  readonly lat?: number;
  /** Set behind the far land: an airport or city code, a short name, or one CJK character. */
  readonly code?: string;
  readonly landmark?: CoverLandmark;
  /** Hero only: the frame's height over its width. */
  readonly aspect?: number;
};

/** A gradient, by its name in the drawing's `gradients`. */
export type CoverFill = string | { readonly gradient: string };

export type CoverMark = {
  readonly motion?: 'air' | 'beacon';
  readonly d: string;
  readonly fill: CoverFill;
  readonly opacity?: number;
};

export type CoverGradient = {
  readonly name: string;
  readonly kind: 'linear' | 'radial';
  /** Color, offset 0–1, opacity 0–1. */
  readonly stops: readonly (readonly [string, number, number])[];
};

export type CoverLayer = {
  readonly marks: readonly CoverMark[];
  /** Land mirrored in still water below `axis`. */
  readonly mirror?: {
    readonly axis: number;
    readonly opacity: number;
    readonly marks: readonly CoverMark[];
  };
};

export type CoverLettering = {
  readonly text: string;
  readonly x: number;
  /** The baseline. */
  readonly y: number;
  readonly size: number;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly fill: string;
  readonly opacity: number;
  /** Mist over the letters' foot. */
  readonly fade: CoverMark;
};

export type CoverDrawing = {
  /** The view box: `0 top width height`. Tall heroes extend the sky upward. */
  readonly width: number;
  readonly top: number;
  readonly height: number;
  readonly gradients: readonly CoverGradient[];
  readonly sky: readonly CoverMark[];
  /** Far to near. The lettering goes in front of the sky, behind the first. */
  readonly layers: readonly CoverLayer[];
  readonly lettering?: CoverLettering;
  readonly front: readonly CoverMark[];
  readonly veil?: CoverMark;
};

// ------------------------------------------------------------------ seeds

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

type Rand = {
  readonly next: () => number;
  readonly range: (min: number, max: number) => number;
  readonly chance: (p: number) => boolean;
};

/** Mulberry32, seeded by the place and what is being drawn. */
function rand(seed: string, salt: string): Rand {
  let a = hash(`${salt}\u0000${seed}`);
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const range = (min: number, max: number) => min + next() * (max - min);
  return {
    next,
    range,
    chance: (p) => next() < p,
  };
}

/**
 * The season at a place in a month (1–12). The tropics stay in summer; the
 * southern hemisphere's seasons are turned around.
 */
export function coverSeason(month: number, lat: number | undefined, scene: SceneName): Season {
  if (scene === 'tropics' || (lat !== undefined && Math.abs(lat) < 20)) return 'summer';
  const m = lat !== undefined && lat < 0 ? ((month + 5) % 12) + 1 : month;
  return m <= 2 || m === 12 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn';
}

/**
 * The sky a cover wears, fixed by its seed so a list of trips varies and a
 * cover never changes by itself. Polar winters are always night, for the aurora.
 */
export function coverSky(seed: string, lat: number | undefined, season: Season): SkyName {
  if (lat !== undefined && Math.abs(lat) > 55 && season === 'winter') return 'night';
  const x = hash(`tupa-sky-6476\u0000${seed}`) % 100;
  return x < 38 ? 'dusk' : x < 58 ? 'dawn' : x < 82 ? 'day' : 'night';
}

// ------------------------------------------------------------------ paths

type Pt = readonly [number, number];

const f = (n: number) => (Math.round(n * 10) / 10).toString();
const line = (pts: readonly Pt[]) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}`;
const poly = (pts: readonly Pt[]) => `${line(pts)}Z`;

function smooth(pts: readonly Pt[]): string {
  const first = pts[0];
  if (first === undefined) return '';
  let d = `M${f(first[0])} ${f(first[1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i] ?? first;
    const p0 = pts[i - 1] ?? p1;
    const p2 = pts[i + 1] ?? p1;
    const p3 = pts[i + 2] ?? p2;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** A layer filled down past the bottom edge, from its top line. */
const area = (top: readonly Pt[], w: number, h: number) =>
  `${smooth(top)}L${f(w + 30)} ${f(h + 30)}L-30 ${f(h + 30)}Z`;

const circle = (cx: number, cy: number, r: number) =>
  `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;

const rect = (x: number, y: number, w: number, h: number) =>
  poly([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);

/** A band between a top line and the same line moved down by `thick`. */
const band = (fn: (x: number) => number, w: number, step: number, thick: number) =>
  `${smooth(sample(fn, w, step))}L${smooth(sample((x) => fn(x) + thick, w, step).reverse()).slice(1)}Z`;

type Profile = (x: number) => number;

function wave(r: Rand, base: number, amp: number, w: number, waves: number): Profile {
  const parts = Array.from({ length: waves }, (_, i) => ({
    fq: ((i + 1) * (0.6 + r.next() * 0.8) * Math.PI * 2) / w,
    ph: r.next() * Math.PI * 2,
    a: (amp * (0.55 + r.next() * 0.45)) / (i + 1),
  }));
  return (x) => base + parts.reduce((y, c) => y + c.a * Math.sin(c.fq * x + c.ph), 0);
}

function sample(fn: Profile, w: number, step: number): Pt[] {
  const pts: Pt[] = [];
  for (let x = -20; x < w + 20; x += step) pts.push([x, fn(x)]);
  pts.push([w + 20, fn(w + 20)]);
  return pts;
}

type Peak = { apex: Pt; left: Pt; right: Pt; sl: Pt; sr: Pt };

function peaks(r: Rand, w: number, base: number, amp: number, count: number) {
  const slot = (w + 40) / count;
  const apexes: Pt[] = Array.from({ length: count }, (_, i) => [
    -20 + slot * (i + 0.5) + r.range(-0.22, 0.22) * slot,
    base - amp * r.range(0.55, 1),
  ]);
  const feet: Pt[] = [[-20, base + amp * 0.15]];
  for (let i = 0; i < count - 1; i++) {
    const a = apexes[i];
    const b = apexes[i + 1];
    if (a === undefined || b === undefined) continue;
    feet.push([
      (a[0] + b[0]) / 2 + r.range(-0.1, 0.1) * slot,
      Math.max(a[1], b[1]) + amp * r.range(0.35, 0.6),
    ]);
  }
  feet.push([w + 20, base + amp * 0.1]);
  const pts: Pt[] = [feet[0] ?? [-20, base]];
  const list: Peak[] = [];
  apexes.forEach((a, i) => {
    const left = feet[i] ?? a;
    const right = feet[i + 1] ?? a;
    const sl: Pt = [
      a[0] + (left[0] - a[0]) * r.range(0.4, 0.6),
      a[1] + (left[1] - a[1]) * r.range(0.4, 0.55) - 2,
    ];
    const sr: Pt = [
      a[0] + (right[0] - a[0]) * r.range(0.4, 0.6),
      a[1] + (right[1] - a[1]) * r.range(0.4, 0.55) - 2,
    ];
    pts.push(sl, a, sr, right);
    list.push({ apex: a, left, right, sl, sr });
  });
  return { pts, list };
}

type Crest = { c: Pt; v: Pt };

/** Dunes: long windward slopes, crisp lee faces turned from the sun. */
function dunes(r: Rand, w: number, base: number, amp: number, count: number, mirror: boolean) {
  const fx = (x: number) => (mirror ? w - x : x);
  const slot = (w + 40) / count;
  const pts: Pt[] = [[fx(-20), base + amp * 0.3]];
  const crests: Crest[] = [];
  let x = -20;
  for (let i = 0; i < count; i++) {
    const cx = -20 + slot * (i + 0.6) + r.range(-0.1, 0.1) * slot;
    const cy = base - amp * r.range(0.6, 1);
    const vx = cx + slot * r.range(0.25, 0.35);
    const vy = base + amp * r.range(0.15, 0.35);
    pts.push(
      [fx((x + cx) / 2), (base + amp * 0.3 + cy) / 2 + amp * 0.18],
      [fx(cx), cy],
      [fx(cx + (vx - cx) * 0.5), cy + (vy - cy) * 0.75],
      [fx(vx), vy],
    );
    crests.push({ c: [fx(cx), cy], v: [fx(vx), vy] });
    x = vx;
  }
  pts.push([fx(w + 20), base]);
  pts.sort((a, b) => a[0] - b[0]);
  return { pts, crests };
}

type Block = { x: number; w: number; top: number };

function skyline(
  r: Rand,
  w: number,
  base: number,
  amp: number,
  minW: number,
  maxW: number,
  towers: number,
) {
  const pts: Pt[] = [[-20, base + amp]];
  const blocks: Block[] = [];
  let x = -20;
  while (x < w + 20) {
    const bw = r.range(minW, maxW);
    const tower = r.chance(towers);
    const top = tower ? base - amp * r.range(0.9, 1.3) : base - amp * r.range(0, 0.65);
    const roof = r.next();
    if (tower && roof < 0.5) {
      const mid = x + bw / 2;
      const spire = top - amp * 0.35;
      pts.push(
        [x, top],
        [mid - 1, top],
        [mid - 1, spire],
        [mid + 1, spire],
        [mid + 1, top],
        [x + bw, top],
      );
    } else if (roof < 0.15) {
      pts.push([x, top], [x + bw / 2, top - bw * 0.35], [x + bw, top]);
    } else if (roof < 0.3) {
      pts.push(
        [x, top + 4],
        [x + bw * 0.2, top + 4],
        [x + bw * 0.2, top],
        [x + bw * 0.8, top],
        [x + bw * 0.8, top + 4],
        [x + bw, top + 4],
      );
    } else {
      pts.push([x, top], [x + bw, top]);
    }
    blocks.push({ x, w: bw, top });
    x += bw;
  }
  pts.push([w + 20, base + amp]);
  return { pts, blocks };
}

// ------------------------------------------------------------------ motifs

function pine(x: number, base: number, h: number): string {
  const w = h * 0.5;
  let d = rect(x - h * 0.03, base - h * 0.12, h * 0.06, h * 0.14);
  for (let i = 0; i < 3; i++) {
    const bottom = base - h * 0.08 - h * i * 0.25;
    const top = base - h * (0.48 + i * 0.26);
    const half = (w / 2) * (1 - i * 0.24);
    d += poly([
      [x - half, bottom],
      [x, top],
      [x + half, bottom],
    ]);
  }
  return d;
}

function palm(r: Rand, x: number, base: number, h: number, lean: number): string {
  const crown: Pt = [x + lean, base - h];
  const bow: Pt = [x + lean * 0.2 + h * 0.06, base - h * 0.5];
  const tw = Math.max(1.2, h * 0.022);
  let d = `M${f(x - tw)} ${f(base)}Q${f(bow[0] - tw * 0.7)} ${f(bow[1])} ${f(crown[0] - tw * 0.5)} ${f(crown[1])}L${f(crown[0] + tw * 0.5)} ${f(crown[1])}Q${f(bow[0] + tw * 0.7)} ${f(bow[1])} ${f(x + tw)} ${f(base)}Z`;
  const fronds = 7;
  for (let i = 0; i < fronds; i++) {
    const a = Math.PI + (i / (fronds - 1)) * Math.PI + r.range(-0.15, 0.15);
    const len = h * r.range(0.32, 0.42);
    const side = Math.abs(Math.cos(a));
    const tip: Pt = [
      crown[0] + Math.cos(a) * len,
      crown[1] + Math.sin(a) * len * 0.5 + len * 0.55 * side,
    ];
    const dx = tip[0] - crown[0];
    const dy = tip[1] - crown[1];
    const n = Math.hypot(dx, dy) || 1;
    const nx = -dy / n;
    const ny = dx / n;
    const sg = ny > 0 ? -1 : 1;
    const mid: Pt = [(crown[0] + tip[0]) / 2, (crown[1] + tip[1]) / 2];
    const wd = len * 0.22;
    const outer: Pt = [mid[0] + nx * wd * sg, mid[1] + ny * wd * sg - len * 0.22];
    const inner: Pt = [mid[0] - nx * wd * 0.2 * sg, mid[1] - ny * wd * 0.2 * sg - len * 0.08];
    d += `M${f(crown[0])} ${f(crown[1])}Q${f(outer[0])} ${f(outer[1])} ${f(tip[0])} ${f(tip[1])}Q${f(inner[0])} ${f(inner[1])} ${f(crown[0])} ${f(crown[1])}Z`;
  }
  return d;
}

/** A palm with a fuller crown: two rings of fronds. */
function bigPalm(r: Rand, x: number, base: number, h: number, lean: number): string {
  return (
    palm(r, x, base, h, lean) + palm(rand(`${x}`, 'p2'), x + lean * 0.02, base - 0.01, h, lean)
  );
}

/** Five-storey pagoda: tiers with upturned eaves, a finial on top. */
function pagoda(x: number, base: number, h: number): string {
  const tiers = 5;
  const unit = h / (tiers + 1.3);
  let d = '';
  let y = base;
  for (let i = 0; i < tiers; i++) {
    const bw = unit * (1.5 - i * 0.16);
    const ew = bw * 1.75;
    const bodyH = unit * 0.55;
    d += rect(x - bw / 2, y - bodyH, bw, bodyH + 0.5);
    y -= bodyH;
    const roofH = unit * 0.42;
    d += `M${f(x - ew / 2)} ${f(y - roofH * 0.55)}Q${f(x - ew * 0.3)} ${f(y - roofH * 0.05)} ${f(x - bw * 0.35)} ${f(y - roofH * 0.2)}L${f(x)} ${f(y - roofH)}L${f(x + bw * 0.35)} ${f(y - roofH * 0.2)}Q${f(x + ew * 0.3)} ${f(y - roofH * 0.05)} ${f(x + ew / 2)} ${f(y - roofH * 0.55)}L${f(x + ew * 0.42)} ${f(y + 0.5)}L${f(x - ew * 0.42)} ${f(y + 0.5)}Z`;
    y -= roofH * 0.75;
  }
  d += rect(x - unit * 0.05, y - unit * 1.2, unit * 0.1, unit * 1.25);
  for (let k = 0; k < 4; k++)
    d += rect(x - unit * 0.14, y - unit * (0.3 + k * 0.2), unit * 0.28, unit * 0.06);
  return d;
}

function lighthouse(x: number, base: number, h: number) {
  const w = h * 0.22;
  return {
    tower: poly([
      [x - w * 0.6, base],
      [x - w * 0.38, base - h * 0.8],
      [x + w * 0.38, base - h * 0.8],
      [x + w * 0.6, base],
    ]),
    cap: poly([
      [x - w * 0.5, base - h * 0.8],
      [x, base - h],
      [x + w * 0.5, base - h * 0.8],
    ]),
    stripe: poly([
      [x - w * 0.53, base - h * 0.35],
      [x - w * 0.47, base - h * 0.5],
      [x + w * 0.47, base - h * 0.5],
      [x + w * 0.53, base - h * 0.35],
    ]),
  };
}

const MAPLE: readonly Pt[] = [
  [0, -1],
  [0.12, -0.62],
  [0.42, -0.78],
  [0.34, -0.42],
  [0.82, -0.5],
  [0.62, -0.18],
  [0.95, 0.05],
  [0.5, 0.12],
  [0.42, 0.38],
  [0.08, 0.28],
  [0.05, 0.85],
  [-0.05, 0.85],
  [-0.08, 0.28],
  [-0.42, 0.38],
  [-0.5, 0.12],
  [-0.95, 0.05],
  [-0.62, -0.18],
  [-0.82, -0.5],
  [-0.34, -0.42],
  [-0.42, -0.78],
  [-0.12, -0.62],
];

function leaf(cx: number, cy: number, s: number, rot: number): string {
  const c = Math.cos(rot);
  const sn = Math.sin(rot);
  return poly(MAPLE.map(([x, y]) => [cx + (x * c - y * sn) * s, cy + (x * sn + y * c) * s]));
}

/** A ribbon of aurora: the band between two waves. */
function ribbon(r: Rand, w: number, y: number, amp: number, thick: number): string {
  const a = wave(r, y, amp, w, 2);
  const top = sample(a, w, 20);
  const bottom = sample((x) => a(x) + thick * (0.6 + 0.4 * Math.sin(x / 40)), w, 20).reverse();
  return `${smooth(top)}L${smooth(bottom).slice(1)}Z`;
}

function stars(r: Rand, w: number, from: number, to: number, count: number, size: number) {
  let d = '';
  for (let i = 0; i < count; i++)
    d += circle(r.range(0, w), r.range(from, to), size * r.range(0.5, 1.1));
  return d;
}

function camel(x: number, base: number, s: number, dir: number): string {
  const P: readonly Pt[] = [
    [-0.5, -0.55],
    [-0.38, -0.86],
    [-0.22, -0.95],
    [-0.05, -0.78],
    [0.1, -0.64],
    [0.26, -0.6],
    [0.42, -0.8],
    [0.5, -0.96],
    [0.66, -0.94],
    [0.69, -0.87],
    [0.56, -0.84],
    [0.48, -0.52],
    [0.3, -0.36],
    [0.3, 0],
    [0.24, 0],
    [0.2, -0.32],
    [0.1, -0.33],
    [0.12, 0],
    [0.06, 0],
    [0.02, -0.33],
    [-0.3, -0.33],
    [-0.3, 0],
    [-0.36, 0],
    [-0.38, -0.33],
    [-0.42, -0.33],
    [-0.42, 0],
    [-0.48, 0],
    [-0.5, -0.36],
    [-0.56, -0.42],
    [-0.6, -0.36],
    [-0.56, -0.5],
  ];
  return poly(P.map(([px, py]) => [x + px * s * dir, base + py * s]));
}

function cloud(cx: number, cy: number, w: number, h: number): string {
  const l = cx - w / 2;
  const r = cx + w / 2;
  return `M${f(l)} ${f(cy)}C${f(l + w * 0.02)} ${f(cy - h * 0.55)} ${f(l + w * 0.16)} ${f(cy - h * 0.6)} ${f(l + w * 0.26)} ${f(cy - h * 0.5)}C${f(l + w * 0.3)} ${f(cy - h * 1.05)} ${f(l + w * 0.52)} ${f(cy - h * 1.1)} ${f(l + w * 0.58)} ${f(cy - h * 0.7)}C${f(l + w * 0.66)} ${f(cy - h * 0.95)} ${f(l + w * 0.84)} ${f(cy - h * 0.85)} ${f(l + w * 0.86)} ${f(cy - h * 0.45)}C${f(r - w * 0.04)} ${f(cy - h * 0.45)} ${f(r)} ${f(cy - h * 0.2)} ${f(r)} ${f(cy)}Z`;
}

function boat(x: number, y: number, s: number, dir: number) {
  const hull = `M${f(x - s * 0.55)} ${f(y - s * 0.1)}Q${f(x)} ${f(y + s * 0.16)} ${f(x + s * 0.55)} ${f(y - s * 0.1)}L${f(x + s * 0.4)} ${f(y + s * 0.02)}Q${f(x)} ${f(y + s * 0.12)} ${f(x - s * 0.4)} ${f(y + s * 0.02)}Z`;
  const sail =
    poly([
      [x + s * 0.02 * dir, y - s * 0.1],
      [x + s * 0.02 * dir, y - s * 0.95],
      [x + s * 0.42 * dir, y - s * 0.14],
    ]) +
    poly([
      [x - s * 0.04 * dir, y - s * 0.12],
      [x - s * 0.04 * dir, y - s * 0.75],
      [x - s * 0.3 * dir, y - s * 0.12],
    ]);
  return { hull, sail };
}

function cypress(x: number, base: number, h: number): string {
  const w = h * 0.16;
  return `M${f(x)} ${f(base - h)}C${f(x + w * 0.9)} ${f(base - h * 0.6)} ${f(x + w * 0.7)} ${f(base - h * 0.1)} ${f(x + w * 0.15)} ${f(base)}L${f(x - w * 0.15)} ${f(base)}C${f(x - w * 0.7)} ${f(base - h * 0.1)} ${f(x - w * 0.9)} ${f(base - h * 0.6)} ${f(x)} ${f(base - h)}Z`;
}

function house(x: number, base: number, s: number) {
  return {
    wall: rect(x - s * 0.5, base - s * 0.62, s, s * 0.64),
    roof: poly([
      [x - s * 0.62, base - s * 0.6],
      [x, base - s * 1.02],
      [x + s * 0.62, base - s * 0.6],
    ]),
    win: rect(x - s * 0.14, base - s * 0.42, s * 0.22, s * 0.2),
  };
}

function gull(x: number, y: number, s: number): string {
  return `M${f(x - s)} ${f(y)}Q${f(x - s * 0.5)} ${f(y - s * 0.55)} ${f(x)} ${f(y)}Q${f(x + s * 0.5)} ${f(y - s * 0.55)} ${f(x + s)} ${f(y)}Q${f(x + s * 0.5)} ${f(y - s * 0.3)} ${f(x)} ${f(y + s * 0.18)}Q${f(x - s * 0.5)} ${f(y - s * 0.3)} ${f(x - s)} ${f(y)}Z`;
}

// ------------------------------------------------------------------ lettering

const CJK = /[\u3040-\u30FF\u3400-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF]/;

/** Whether a code is a single CJK character, set larger than Latin letters. */
export function isGlyphCode(code: string): boolean {
  return CJK.test(code);
}

// ------------------------------------------------------------------ drawing

/** The logical size of a cover: heroes are 390 wide, squares 120. */
function frame(variant: CoverVariant, aspect: number | undefined) {
  if (variant !== 'hero') return { w: 120, h: 120, top: 0, full: 120 };
  const full = 390 * (aspect ?? 300 / 390);
  // The land keeps a sane height; a taller frame shows more sky above it.
  const h = Math.max(260, Math.min(480, full));
  return { w: 390, h, top: h - full, full };
}

export function drawCover(input: CoverInput): CoverDrawing {
  const { scene, seed, sky, season, palette: p, variant } = input;
  const { w, h, top: frameTop, full } = frame(variant, input.aspect);
  const L = p.scene;
  const sq = variant !== 'hero';
  const mini = variant === 'mini';
  const lat = input.lat ?? 0;
  const low = sky === 'dawn' || sky === 'dusk';
  const night = sky === 'night';
  const haze = p.haze;
  const near = p.near;
  const hor = p.horizon;
  const warm = p.warm;
  const r = rand(seed, 'illo');
  const lr = rand(seed, 'layers');
  const n = variant === 'hero' ? 5 : variant === 'card' ? 4 : 3;
  const y0 = h * (sq ? (mini ? 0.5 : 0.48) : 0.46);
  const y1 = h * (sq ? 0.82 : 0.8);
  const base = (i: number) => y0 + ((y1 - y0) * i) / Math.max(1, n - 1);
  /** Aerial perspective: far layers fade into the haze. */
  const depth = (i: number) => mixColor(haze, near, Math.pow((i + 1) / n, 1.05));
  const sideRight = sky === 'dawn' ? false : sky === 'dusk' ? true : r.chance(0.5);
  const sx = w * (sideRight ? (sq ? 0.68 : 0.72) : sq ? 0.32 : 0.28);
  const sr = mini ? 20 : sq ? 14 : 24;
  const sy = low ? y0 - sr * 0.2 : h * (sq ? 0.26 : 0.2);
  /** Faces turned to the sun's side catch its light. */
  const mirror = sx > w / 2;

  const gradients: CoverGradient[] = [
    { name: 'sky', kind: 'linear', stops: p.sky.map(([c, o]) => [c, o, 1] as const) },
    {
      name: 'halo',
      kind: 'radial',
      stops: [
        [p.halo, 0, p.haloOpacity],
        [p.halo, 0.35, p.haloOpacity * 0.35],
        [p.halo, 1, 0],
      ],
    },
    {
      name: 'mist',
      kind: 'linear',
      stops: [
        [haze, 0, 0],
        [haze, 1, 0.75],
      ],
    },
  ];

  // Sky: gradient, halo, stars, aurora, clouds, then the sun or moon.
  const skyMarks: CoverMark[] = [
    { d: rect(-1, frameTop - 1, w + 2, h - frameTop + 2), fill: { gradient: 'sky' } },
    { d: circle(sx, sy, sr * (mini ? 3.2 : 5)), fill: { gradient: 'halo' } },
  ];
  if (p.starOpacity > 0) {
    skyMarks.push({
      d: stars(
        rand(seed, 'st'),
        w,
        frameTop + 2,
        y0 * 0.85,
        mini ? 7 : sq ? 16 : 50,
        mini ? 1.5 : 1,
      ),
      ...(night && { motion: 'air' as const }),
      fill: p.star,
      opacity: p.starOpacity,
    });
  }
  if (night && Math.abs(lat) > 55) {
    gradients.push({
      name: 'aurora',
      kind: 'linear',
      stops: [
        [p.aurora[0], 0, 0],
        [p.aurora[1], 0.55, 0.85],
        [p.aurora[2], 1, 0],
      ],
    });
    const ar = rand(seed, 'aurora');
    skyMarks.push({
      d: ribbon(ar, w, h * (sq ? 0.2 : 0.16), h * 0.08, h * 0.16),
      fill: { gradient: 'aurora' },
      opacity: 0.85,
    });
    if (!mini) {
      skyMarks.push({
        d: ribbon(ar, w, h * 0.3, h * 0.06, h * 0.1),
        fill: { gradient: 'aurora' },
        opacity: 0.45,
      });
    }
  }
  if (p.cloudOpacity > 0 && !mini) {
    const cr = rand(seed, 'cloud');
    let d = '';
    for (let k = 0; k < (sq ? 2 : 3); k++) {
      const cw = w * cr.range(0.22, 0.36);
      const pos = [0.19, 0.43, 0.09][k] ?? 0.2;
      const cx = (sideRight ? pos : 1 - pos) * w;
      d += cloud(cx, h * (0.135 + k * 0.115), cw, Math.min(h * 0.08, cw * 0.19));
    }
    skyMarks.push({ d, fill: p.cloud, opacity: p.cloudOpacity * 0.78, motion: 'air' });
  }
  skyMarks.push(
    { d: circle(sx, sy, sr * 1.4), fill: p.sun, opacity: 0.16 },
    { d: circle(sx, sy, sr), fill: p.sun },
  );
  if (night)
    skyMarks.push({ d: circle(sx + sr * 0.38, sy - sr * 0.22, sr * 0.86), fill: p.moonShade });

  const layers: CoverLayer[] = [];
  const front: CoverMark[] = [];
  const mist = (top: number, bottom: number, o = 0.8): CoverMark => ({
    d: rect(-20, top, w + 40, Math.max(1, bottom - top)),
    fill: { gradient: 'mist' },
    opacity: mini ? o * 0.6 : o,
  });
  const glint = (x: number, y: number, width: number, count: number, gap: number): CoverMark => {
    let d = '';
    for (let k = 0; k < count; k++) {
      const gw = width * (1 - k * 0.09) * lr.range(0.7, 1.1);
      d += rect(x - gw / 2 + lr.range(-2, 2), y + k * gap, gw, sq ? 1.2 : 1.8);
    }
    return { d, fill: p.glint, opacity: p.glintOpacity };
  };
  /** Falling leaves or petals, or snow in winter. */
  const particles = (count: number, top: number, bottom: number, size: number) => {
    const pr = rand(seed, 'parts');
    if (season === 'winter') {
      let d = '';
      for (let k = 0; k < count * 2; k++) {
        d += circle(pr.range(0, w), pr.range(top, bottom), size * pr.range(0.12, 0.25));
      }
      front.push({ d, fill: p.foam, opacity: 0.75 });
      return;
    }
    const colors = p.leaves;
    const byColor = new Map<string, string>();
    for (let k = 0; k < count; k++) {
      const d = leaf(
        pr.range(0, w),
        pr.range(top, bottom),
        size * pr.range(0.7, 1.2),
        pr.range(0, 6),
      );
      const c = colors[Math.floor(pr.next() * colors.length)] ?? p.canopy;
      byColor.set(c, (byColor.get(c) ?? '') + d);
    }
    for (const [c, d] of byColor) front.push({ d, fill: c });
  };

  switch (scene) {
    case 'city': {
      for (let i = 0; i < n; i++) {
        const by = base(i);
        const amp = h * (sq ? 0.14 : 0.12) * (1 - i * 0.1);
        const c = depth(i);
        const marks: CoverMark[] = [];
        if (i < n - 1) {
          const sk = skyline(
            lr,
            w,
            by,
            amp * 1.1,
            sq ? 7 : 12,
            sq ? 16 : 28,
            i === n - 2 ? 0.2 : 0.1,
          );
          marks.push({ d: poly([...sk.pts, [w + 30, h + 30], [-30, h + 30]]), fill: c });
          if (i === n - 2 && !mini) {
            const px = sideRight ? w * 0.3 : w * 0.7;
            marks.push({
              d:
                input.landmark === 'pagoda'
                  ? pagoda(px, by + amp * 0.4, h * (sq ? 0.4 : 0.36))
                  : pine(px, by, h * 0.3),
              fill: c,
            });
          }
          if (L.windows > 0 && i >= n - 3 && !mini) {
            let d = '';
            for (const bl of sk.blocks) {
              for (let y = bl.top + 4; y < h; y += sq ? 4 : 6) {
                for (let x = bl.x + 2; x < bl.x + bl.w - 2; x += sq ? 3 : 5) {
                  if (lr.chance(0.12)) d += rect(x, y, sq ? 1.2 : 2, sq ? 1.5 : 2.4);
                }
              }
            }
            marks.push({ d, fill: L.window, opacity: L.windows * 0.9 });
          }
          marks.push(mist(by - amp * 0.1, base(i + 1) + amp * 0.3));
        } else {
          // Tree crowns in the season's color along the front.
          const fn = wave(lr, by + amp * 0.25, amp * 0.18, w, 3);
          let d = '';
          const step = mini ? 18 : sq ? 12 : 16;
          for (let x = -10; x < w + 10; x += step * lr.range(0.7, 1.1)) {
            d += circle(x, fn(x), step * lr.range(0.55, 0.85));
          }
          const foliage = mixColor(c, p.canopy, season === 'winter' ? 0.15 : 0.55);
          marks.push({ d: area(sample(fn, w, 15), w, h), fill: foliage }, { d, fill: foliage });
        }
        layers.push({ marks });
      }
      if (season !== 'summer')
        particles(mini ? 2 : sq ? 4 : 8, h * 0.4, h * 0.92, mini ? 6 : sq ? 4 : 5);
      break;
    }
    case 'snow': {
      for (let i = 0; i < n; i++) {
        const by = base(i);
        const amp = h * (sq ? 0.14 : 0.12) * (1 - i * 0.1);
        const t = (i + 1) / n;
        const fn = wave(lr, by, amp * 0.55, w, 2);
        const top = sample(fn, w, 12);
        const snow = mixColor(haze, L.snow, 0.35 + t * 0.6);
        const marks: CoverMark[] = [
          { d: area(top, w, h), fill: snow },
          {
            d: area(
              top.map(([x, y]) => [x, y + amp * 0.35] as const),
              w,
              h,
            ),
            fill: mixColor(snow, L.land[1], 0.35),
          },
        ];
        if (i > 0) {
          const count = mini ? 3 : sq ? 4 + i : 6 + i * 2;
          let d = '';
          for (let k = 0; k < count; k++) {
            const x = lr.range(-5, w + 5);
            const ph =
              (i === n - 1 ? (mini ? 40 : sq ? 30 : 44) : sq ? 14 : 20) * lr.range(0.7, 1.2);
            d += pine(x, fn(x) + 4, ph);
          }
          marks.push({ d, fill: depth(i) });
        }
        if (i === n - 2 && !mini) {
          // A cabin with a warm window: the place you're heading to.
          const cx = sideRight ? w * 0.3 : w * 0.7;
          const cabin = fn(cx) + 2;
          const hs = house(cx, cabin, sq ? 12 : 20);
          marks.push(
            { d: rect(cx - (sq ? 6 : 10), cabin - 1, sq ? 12 : 20, 5), fill: depth(i) },
            {
              d: poly([
                [cx - 17, cabin + 4],
                [cx, cabin + 2],
                [cx + 17, cabin + 5],
                [cx + 6, cabin + 7],
              ]),
              fill: snow,
            },
          );
          marks.push(
            { d: hs.wall, fill: depth(i) },
            { d: hs.roof, fill: mixColor(L.snow, haze, 0.1) },
            { d: hs.win, fill: L.window },
            { d: circle(cx, fn(cx) - (sq ? 3 : 5), sq ? 8 : 14), fill: L.window, opacity: 0.18 },
          );
        }
        if (i < n - 1) marks.push(mist(by - amp * 0.1, base(i + 1) + amp * 0.3, 0.6));
        layers.push({ marks });
      }
      if (!mini) particles(sq ? 8 : 18, 0, h, sq ? 6 : 8);
      break;
    }
    case 'mountains': {
      // A far range with snow, a dominant lit peak, a still lake mirroring both, shore pines.
      const lake = h * 0.7;
      const pk = peaks(lr, w, y0, h * 0.24, mini ? 2 : 3);
      const far: CoverMark[] = [
        { d: poly([...pk.pts, [w + 30, lake + 2], [-30, lake + 2]]), fill: depth(0) },
      ];
      const lit0 = mixColor(depth(0), low ? warm : hor, 0.3);
      const caps = mixColor(L.snow, haze, 0.3);
      let litD = '';
      let capD = '';
      for (const pt of pk.list) {
        const foot = mirror ? pt.right : pt.left;
        const sh = mirror ? pt.sr : pt.sl;
        litD += poly([
          pt.apex,
          sh,
          foot,
          [pt.apex[0] + (mirror ? -1 : 1) * Math.abs(foot[0] - pt.apex[0]) * 0.18, foot[1]],
        ]);
        const l: Pt = [
          pt.apex[0] + (pt.sl[0] - pt.apex[0]) * 0.45,
          pt.apex[1] + (pt.sl[1] - pt.apex[1]) * 0.45,
        ];
        const rr: Pt = [
          pt.apex[0] + (pt.sr[0] - pt.apex[0]) * 0.45,
          pt.apex[1] + (pt.sr[1] - pt.apex[1]) * 0.45,
        ];
        capD += poly([
          pt.apex,
          l,
          [(l[0] + pt.apex[0]) / 2 + 1, l[1] - 2],
          [pt.apex[0], l[1] + 3],
          [(rr[0] + pt.apex[0]) / 2, rr[1] - 1],
          rr,
        ]);
      }
      far.push({ d: litD, fill: lit0 }, { d: capD, fill: caps, opacity: 0.9 }, mist(y0, lake, 0.7));
      // The hero peak: tall, off-centre, alpenglow on the sun side.
      const px = sideRight ? w * 0.36 : w * 0.64;
      const top = h * (sq ? 0.2 : 0.13);
      const foot = lake + 2;
      const half = w * (sq ? 0.36 : 0.28);
      const rise = foot - top;
      const c1 = mixColor(haze, near, 0.55);
      const lit = low ? mixColor(c1, warm, 0.5) : mixColor(c1, hor, 0.38);
      const right: Pt[] = [
        [px, top],
        [px + half * 0.08, top + rise * 0.1],
        [px + half * 0.3, foot - rise * 0.6],
        [px + half * 0.6, foot - rise * 0.3],
        [px + half, foot],
        [px + half * 0.05, foot],
      ];
      const left: Pt[] = [
        [px, top],
        [px - half * 0.05, top + 4],
        [px - half * 0.22, foot - rise * 0.72],
        [px - half * 0.55, foot - rise * 0.38],
        [px - half, foot],
        [px - half * 0.05, foot],
      ];
      const peak: CoverMark[] = [
        {
          d: poly([
            [px - half, foot],
            [px - half * 0.55, foot - rise * 0.38],
            [px - half * 0.22, foot - rise * 0.72],
            [px - half * 0.05, top + 4],
            [px, top],
            [px + half * 0.08, top + rise * 0.1],
            [px + half * 0.3, foot - rise * 0.6],
            [px + half * 0.6, foot - rise * 0.3],
            [px + half, foot],
          ]),
          fill: c1,
        },
        { d: poly(mirror ? right : left), fill: lit },
        {
          d: poly([
            [px, top],
            [px - half * 0.05, top + 4],
            [px - half * 0.14, top + rise * 0.2],
            [px - half * 0.04, top + rise * 0.16],
            [px + half * 0.03, top + rise * 0.26],
            [px + half * 0.1, top + rise * 0.13],
            [px + half * 0.08, top + rise * 0.1],
          ]),
          fill: low ? mixColor(L.snow, warm, 0.2) : L.snow,
        },
      ];
      // Foothills on the far shore.
      const fh = wave(lr, lake - h * 0.03, h * 0.02, w, 2);
      peak.push({ d: area(sample(fh, w, 20), w, lake + 2), fill: depth(2) });
      if (!mini) {
        let d = '';
        for (let k = 0; k < (sq ? 8 : 16); k++) {
          const x = lr.range(0, w);
          d += pine(x, fh(x) + 3, (sq ? 10 : 14) * lr.range(0.6, 1.2));
        }
        peak.push({ d, fill: mixColor(depth(2), p.larch, 0.5) });
      }
      layers.push({ marks: far }, { marks: peak });
      // The lake: its gradient, the range upside down in it, the sun's path.
      gradients.push({
        name: 'lake',
        kind: 'linear',
        stops: [
          [p.lakeTop, 0, 1],
          [p.lakeBottom, 1, 1],
        ],
      });
      let shimmer = '';
      for (let k = 0; k < (mini ? 3 : 7); k++) {
        shimmer += rect(lr.range(0, w), lr.range(lake + 6, h * 0.95), lr.range(8, 30), 0.8);
      }
      layers.push({
        marks: [{ d: rect(-1, lake, w + 2, h - lake + 30), fill: { gradient: 'lake' } }],
        mirror: { axis: lake, opacity: 0.42, marks: [...far, ...peak] },
      });
      layers.push({
        marks: [
          glint(sx, lake + 4, sr * 1.75, mini ? 3 : 6, sq ? 4 : 5),
          { d: shimmer, fill: p.foam, opacity: 0.25 },
        ],
      });
      // The near shore, with pines cropped at the edge.
      const nf = (x: number) => h * 0.92 + Math.sin(x / 30) * 3;
      let shore = area(sample(nf, w, 20), w, h);
      for (let k = 0; k < (mini ? 2 : sq ? 3 : 5); k++) {
        const x = (sideRight ? w * 0.94 : w * 0.06) + (sideRight ? -1 : 1) * k * w * 0.07;
        shore += pine(x, h + 2, h * (mini ? 0.5 : 0.42) * (1 - k * 0.15));
      }
      layers.push({ marks: [{ d: shore, fill: near }] });
      if (season === 'autumn' && !mini) particles(sq ? 3 : 6, h * 0.3, h * 0.8, sq ? 4 : 5);
      break;
    }
    case 'desert': {
      for (let i = 0; i < n; i++) {
        const by = base(i);
        const amp = h * (sq ? 0.14 : 0.12) * (1 - i * 0.1);
        const t = (i + 1) / n;
        const dn = dunes(lr, w, by, amp * (1.3 - i * 0.1), i === 0 ? 3 : 2, mirror);
        const k = Math.min(2, i) as 0 | 1 | 2;
        const litC = mixColor(haze, L.lit[k], 0.35 + 0.65 * t);
        const shade = mixColor(haze, L.land[k], 0.35 + 0.65 * t);
        const marks: CoverMark[] = [{ d: area(dn.pts, w, h), fill: litC }];
        let faces = '';
        for (const c of dn.crests) {
          const hollow: Pt = [c.c[0] + (c.v[0] - c.c[0]) * 0.3, c.v[1] + amp * 0.7];
          faces += `M${f(c.c[0])} ${f(c.c[1])}Q${f(c.c[0] + (c.v[0] - c.c[0]) * 0.5)} ${f(c.c[1] + (c.v[1] - c.c[1]) * 0.8)} ${f(c.v[0])} ${f(c.v[1])}Q${f(hollow[0])} ${f(hollow[1])} ${f(c.c[0])} ${f(c.c[1])}Z`;
        }
        marks.push({ d: faces, fill: shade });
        const crest = dn.crests[0];
        if (i === n - 2 && !mini && crest !== undefined) {
          // A caravan on the crest: the scale cue that makes the dunes huge.
          const s = sq ? 7 : 11;
          let d = '';
          for (let j = 0; j < 3; j++) {
            d += camel(
              crest.c[0] + (mirror ? 1 : -1) * (j * s * 1.5 + s * 1.2),
              crest.c[1] + j * s * 0.18 + 1,
              s,
              mirror ? -1 : 1,
            );
          }
          const dir = mirror ? 1 : -1;
          const ledge = (k: number): Pt => [
            crest.c[0] + dir * k * s,
            crest.c[1] + (k - 1.2) * s * 0.12 + 0.5,
          ];
          marks.push({
            d: poly([
              crest.c,
              ledge(1),
              ledge(5),
              [ledge(6)[0], crest.c[1] + amp * 0.88],
              [crest.c[0], crest.c[1] + amp],
            ]),
            fill: litC,
          });
          marks.push({ d, fill: mixColor(shade, p.ink, 0.45) });
        }
        if (i === n - 1 && !mini) {
          let d = '';
          for (let j = 0; j < (sq ? 3 : 6); j++) {
            const yy = by + amp * 0.6 + j * (sq ? 5 : 8);
            d += band((x) => yy + Math.sin(x / (sq ? 9 : 14) + j) * 1.2, w, sq ? 6 : 10, 1);
          }
          marks.push({ d, fill: shade, opacity: 0.5 });
        }
        if (i < n - 1) marks.push(mist(by - amp * 0.1, base(i + 1) + amp * 0.3, 0.55));
        layers.push({ marks });
      }
      break;
    }
    case 'tropics': {
      const hz = h * (sq ? 0.54 : 0.52);
      gradients.push(
        {
          name: 'sea',
          kind: 'linear',
          stops: [
            [p.seaTop, 0, 1],
            [p.seaBottom, 1, 1],
          ],
        },
        {
          name: 'horizon',
          kind: 'linear',
          stops: [
            [hor, 0, 0.8],
            [hor, 1, 0],
          ],
        },
      );
      // Far: the sea and low islands on the horizon.
      const far: CoverMark[] = [
        { d: rect(-20, hz, w + 40, h - hz + 20), fill: { gradient: 'sea' } },
        { d: rect(-20, hz, w + 40, h * 0.08), fill: { gradient: 'horizon' } },
      ];
      const il = rand(seed, 'isl');
      let isles = '';
      for (let k = 0; k < (mini ? 1 : 2); k++) {
        const iw = w * il.range(0.16, 0.3);
        const ix = mirror ? il.range(0, w * 0.45) : il.range(w * 0.5, w * 0.9);
        isles += `M${f(ix - iw / 2)} ${f(hz + 0.5)}C${f(ix - iw * 0.2)} ${f(hz - h * 0.03)} ${f(ix + iw * 0.2)} ${f(hz - h * 0.035)} ${f(ix + iw / 2)} ${f(hz + 0.5)}Z`;
      }
      far.push({ d: isles, fill: mixColor(haze, depth(1), 0.4) });
      layers.push({ marks: far });
      // Middle: a volcano across the water, its foot in mist; the sun's path; a sail.
      const vx = mirror ? w * 0.26 : w * 0.74;
      const vw = w * (sq ? 0.5 : 0.36);
      const vh = h * 0.2;
      const middle: CoverMark[] = [
        {
          d: `M${f(vx - vw / 2)} ${f(hz + 1)}C${f(vx - vw * 0.2)} ${f(hz - vh * 0.4)} ${f(vx - vw * 0.1)} ${f(hz - vh)} ${f(vx - vw * 0.04)} ${f(hz - vh)}L${f(vx + vw * 0.05)} ${f(hz - vh * 0.98)}C${f(vx + vw * 0.12)} ${f(hz - vh)} ${f(vx + vw * 0.22)} ${f(hz - vh * 0.4)} ${f(vx + vw / 2)} ${f(hz + 1)}Z`,
          fill: mixColor(haze, near, 0.42),
        },
        { ...mist(hz - vh * 0.35, hz + 1), opacity: 0.7 },
      ];
      if (!mini) {
        middle.push({
          d: cloud(vx + vw * 0.08, hz - vh * 1.02, vw * 0.3, vh * 0.25),
          fill: low ? mixColor(hor, warm, 0.4) : p.foam,
          opacity: 0.55,
        });
      }
      middle.push(glint(sx, hz + 3, sr * 2.4, mini ? 4 : 9, sq ? 3.5 : 6));
      if (!mini) {
        const b = boat(
          sx + (mirror ? -1 : 1) * w * 0.16,
          hz + (h - hz) * 0.32,
          sq ? 14 : 24,
          mirror ? -1 : 1,
        );
        middle.push(
          { d: b.sail, fill: mixColor(depth(2), hor, low ? 0 : 0.1) },
          { d: b.hull, fill: near },
        );
      }
      layers.push({ marks: middle });
      // Near: a corner of beach with surf, palms leaning over the water.
      const left = mirror;
      const ex = left ? -10 : w + 10;
      const nearMarks: CoverMark[] = [
        {
          d: `M${f(ex)} ${f(h * 0.75)}Q${f(left ? w * 0.44 : w * 0.56)} ${f(h * 0.785)} ${f(left ? w * 0.66 : w * 0.34)} ${f(h + 10)}L${f(ex)} ${f(h + 10)}Z`,
          fill: p.foam,
          opacity: 0.55,
        },
        {
          d: `M${f(ex)} ${f(h * 0.76)}Q${f(left ? w * 0.42 : w * 0.58)} ${f(h * 0.8)} ${f(left ? w * 0.62 : w * 0.38)} ${f(h + 10)}L${f(ex)} ${f(h + 10)}Z`,
          fill: mixColor(L.lit[2], haze, 0.08),
        },
      ];
      const pr = rand(seed, 'palm');
      let palms = '';
      for (let k = 0; k < (mini ? 1 : 2); k++) {
        const x = left ? w * (0.14 + k * 0.17) : w * (0.86 - k * 0.17);
        const ph = h * (mini ? 0.82 : sq ? 0.66 : 0.6) * (k > 0 ? 0.76 : 1);
        const root = h * (k === 0 ? 0.88 : 0.91);
        nearMarks.push({
          d: poly([
            [x - 5, root - 1],
            [x + 5, root - 2],
            [x + (left ? -1 : 1) * ph * 0.27, root + 5],
            [x + 1, root + 1],
          ]),
          fill: L.detail,
          opacity: 0.2,
        });
        palms += bigPalm(pr, x, root, ph, (left ? 1 : -1) * ph * 0.24);
      }
      nearMarks.push({ d: palms, fill: L.detail });
      layers.push({ marks: nearMarks });
      break;
    }
    case 'coast': {
      const hz = h * (sq ? 0.56 : 0.54);
      gradients.push(
        {
          name: 'sea',
          kind: 'linear',
          stops: [
            [p.seaTop, 0, 1],
            [p.seaBottom, 1, 1],
          ],
        },
        {
          name: 'horizon',
          kind: 'linear',
          stops: [
            [hor, 0, 0.7],
            [hor, 1, 0],
          ],
        },
      );
      // Far: the other side of the bay, a small town on it, then the sea.
      const f1 = wave(lr, hz - h * 0.08, h * 0.04, w, 3);
      const far: CoverMark[] = [
        { d: area(sample(f1, w, 15), w, hz + 2), fill: depth(0) },
        mist(hz - h * 0.1, hz + 2, 0.7),
      ];
      if (!mini) {
        let town = '';
        for (let k = 0; k < 14; k++) {
          const x = (mirror ? w * 0.05 : w * 0.55) + k * w * 0.028;
          town += rect(x, f1(x) + 2 - lr.range(2, 5), 2, lr.range(2, 5));
        }
        far.push({
          d: town,
          fill: L.windows > 0 ? L.window : mixColor(depth(0), p.foam, 0.5),
          opacity: 0.8,
        });
      }
      far.push(
        { d: rect(-20, hz, w + 40, h - hz + 20), fill: { gradient: 'sea' } },
        { d: rect(-20, hz, w + 40, h * 0.07), fill: { gradient: 'horizon' } },
        glint(sx, hz + 3, sr * 2.2, mini ? 4 : 8, sq ? 3.5 : 6),
      );
      layers.push({ marks: far });
      // Middle: a sailboat and gulls.
      if (!mini) {
        const b = boat(w * 0.5, hz + (h - hz) * 0.3, sq ? 13 : 22, 1);
        let gulls = '';
        for (let k = 0; k < (sq ? 2 : 4); k++) {
          gulls += gull(lr.range(w * 0.3, w * 0.7), lr.range(h * 0.18, h * 0.4), sq ? 2.5 : 4);
        }
        layers.push({
          marks: [
            { d: b.sail, fill: p.sail },
            { d: b.hull, fill: depth(2) },
            { d: gulls, fill: p.gull, opacity: 0.8 },
          ],
        });
      }
      // Near: the headland, white houses on top, the lighthouse and its beam.
      const left = !mirror;
      const hw = w * (mini ? 0.56 : sq ? 0.5 : 0.42);
      const top = h * (sq ? 0.56 : 0.5);
      const ex = left ? -30 : w + 30;
      const dir = left ? 1 : -1;
      const at = (k: number) => ex + dir * (hw * k + 30);
      // The village and tower sit on one flat shelf. The curved slope only
      // begins beyond the entire footprint, even in the tallest layout.
      const floor = top + 2;
      const shelf = at(0.76);
      const cliff = (k: number) => top + (h - top) * k;
      const head: CoverMark[] = [
        {
          d: `M${f(ex)} ${f(floor)}H${f(shelf)}C${f(at(0.94))} ${f(floor)} ${f(at(0.85))} ${f(cliff(0.42))} ${f(at(1.03))} ${f(cliff(0.6))}L${f(at(1.2))} ${f(h + 20)}H${f(ex)}Z`,
          fill: near,
        },
        {
          d: poly([
            [ex, floor],
            [shelf, floor],
            [at(0.82), floor + 2],
            [at(0.72), floor + 6],
            [at(0.55), floor + 5],
            [at(0.32), floor + 10],
            [ex, floor + 7],
          ]),
          fill: mixColor(near, low ? warm : hor, 0.32),
        },
        {
          d: poly([
            [at(0.87), cliff(0.24)],
            [at(0.74), cliff(0.63)],
            [at(0.91), cliff(0.39)],
            [at(0.98), cliff(0.56)],
            [at(0.91), cliff(0.85)],
            [at(1.06), cliff(0.62)],
          ]),
          fill: mixColor(near, hor, 0.12),
        },
        {
          d: poly([
            [at(0.9), cliff(0.63)],
            [at(1.06), cliff(0.56)],
            [at(1.12), cliff(0.64)],
            [at(1.17), cliff(0.65)],
            [at(1.23), cliff(0.79)],
            [at(1.38), cliff(0.87)],
            [at(1.4), h + 20],
            [at(0.94), h + 20],
          ]),
          fill: near,
        },
      ];
      const lx = at(0.62);
      const lhH = h * (mini ? 0.32 : sq ? 0.26 : 0.24);
      const lh = lighthouse(lx, floor, lhH);
      const lamp = floor - lhH * 0.83;
      const footing = lhH * 0.16;
      head.push({
        d: rect(lx - footing, floor - 1, footing * 2, 4),
        fill: mixColor(near, p.tower, 0.34),
      });
      if (low || night) {
        const ly = lamp;
        const bx = lx + dir * w * 0.7;
        head.push(
          {
            d: poly([
              [lx, ly],
              [bx, ly - h * 0.12],
              [bx, ly + h * 0.06],
            ]),
            fill: L.window,
            opacity: 0.24,
            motion: 'beacon',
          },
          { d: circle(lx, ly, lhH * 0.26), fill: L.window, opacity: 0.18, motion: 'beacon' },
        );
      }
      head.push(
        { d: lh.tower, fill: p.tower },
        { d: lh.stripe, fill: p.stripe },
        { d: lh.cap, fill: near },
        { d: rect(lx - lhH * 0.068, lamp - lhH * 0.05, lhH * 0.136, lhH * 0.09), fill: L.window },
        { d: rect(lx - lhH * 0.112, lamp + lhH * 0.04, lhH * 0.224, lhH * 0.025), fill: near },
        { d: rect(lx - lhH * 0.028, floor - lhH * 0.105, lhH * 0.056, lhH * 0.105), fill: near },
        { d: rect(lx - lhH * 0.015, floor - lhH * 0.63, lhH * 0.03, lhH * 0.056), fill: near },
      );
      if (!mini) {
        let walls = '';
        let roofs = '';
        let wins = '';
        for (let k = 0; k < (sq ? 3 : 5); k++) {
          const hs = house(ex + dir * (30 + hw * (0.08 + k * 0.09)), floor, sq ? 8 : 12);
          walls += hs.wall;
          roofs += hs.roof;
          wins += hs.win;
        }
        head.push(
          { d: walls, fill: p.wall },
          { d: roofs, fill: p.roof },
          { d: wins, fill: L.windows > 0 ? L.window : near },
        );
      }
      layers.push({ marks: head });
      break;
    }
    case 'countryside': {
      // Rolling hills striped with fields, a farmhouse with a cypress lane.
      for (let i = 0; i < n; i++) {
        const by = base(i);
        const amp = h * (sq ? 0.12 : 0.1) * (1 - i * 0.1);
        const c = depth(i);
        const fn = wave(lr, by, amp * 0.8, w, 2);
        const marks: CoverMark[] = [
          {
            d: area(sample(fn, w, 12), w, h),
            fill: i === 0 ? c : mixColor(c, p.field, 0.25 + i * 0.06),
          },
        ];
        if (i > 0 && i < n - 1) {
          let stripes = '';
          for (let k = 0; k < 4; k++) {
            const off = amp * (0.35 + k * 0.4);
            stripes += band((x) => fn(x) + off, w, 14, amp * 0.16);
          }
          marks.push({ d: stripes, fill: mixColor(c, p.field, 0.55), opacity: 0.7 });
          if (i === n - 2 && !mini) {
            const hx = sideRight ? w * 0.3 : w * 0.66;
            const hs = house(hx, fn(hx) + 2, sq ? 10 : 16);
            marks.push({
              d: rect(hx - (sq ? 5 : 8), fn(hx) + 1, sq ? 10 : 16, 4),
              fill: mixColor(c, p.foam, 0.32),
            });
            let lane = '';
            for (let k = 0; k < (sq ? 4 : 7); k++) {
              const cx = hx + (k + 1) * (sq ? 6 : 9) * (sideRight ? 1 : -1);
              lane += cypress(cx, fn(cx) + 2, (sq ? 14 : 22) * lr.range(0.85, 1.1));
            }
            marks.push(
              { d: hs.wall, fill: mixColor(c, p.foam, 0.45) },
              { d: hs.roof, fill: p.roof },
              { d: hs.win, fill: L.windows > 0 ? L.window : c },
              { d: lane, fill: mixColor(depth(i + 1), p.ink, 0.15) },
            );
          }
        }
        if (i === n - 1) {
          let trees = '';
          for (let k = 0; k < (mini ? 2 : 3); k++) {
            const cx = (sideRight ? w * 0.08 : w * 0.92) + (sideRight ? 1 : -1) * k * w * 0.08;
            trees += cypress(cx, fn(cx) + 4, h * (mini ? 0.5 : 0.4) * (1 - k * 0.15));
          }
          marks.push({ d: trees, fill: near });
        }
        if (i < n - 1) marks.push(mist(by - amp * 0.1, base(i + 1) + amp * 0.3, 0.6));
        layers.push({ marks });
      }
      if (season === 'autumn' || season === 'spring') {
        particles(mini ? 2 : sq ? 4 : 7, h * 0.35, h * 0.9, mini ? 6 : sq ? 4 : 5);
      }
      break;
    }
  }

  const letter = (code: string): CoverLettering => {
    const glyph = isGlyphCode(code);
    const text = glyph ? (Array.from(code)[0] ?? code) : code.toUpperCase();
    const max = mini ? 54 : sq ? 46 : 128;
    // Fit the word inside the frame: Latin capitals run about 0.6 em wide.
    const room = w - (sq ? 10 : 32);
    const size = glyph
      ? mini
        ? 76
        : sq
          ? 70
          : 150
      : Math.min(max, room / Math.max(1, text.length * 0.6));
    const k = Math.floor(rand(seed, 'v1').next() * 3);
    const spot = sq
      ? ({ x: w / 2, anchor: 'middle' } as const)
      : k === 0
        ? ({ x: 16, anchor: 'start' } as const)
        : k === 1
          ? ({ x: w / 2, anchor: 'middle' } as const)
          : ({ x: w - 16, anchor: 'end' } as const);
    const y = scene === 'mountains' ? y0 - h * 0.08 : y0 + size * 0.18;
    gradients.push({
      name: 'fade',
      kind: 'linear',
      stops: [
        [haze, 0, 0],
        [haze, 1, p.letterFadeOpacity],
      ],
    });
    return {
      text,
      x: spot.x,
      y,
      size,
      anchor: spot.anchor,
      fill: sq ? p.letterSquare : p.letter,
      opacity: p.letterOpacity,
      fade: { d: rect(-1, y - size * 0.3, w + 2, size * 0.32), fill: { gradient: 'fade' } },
    };
  };
  const lettering = input.code === undefined || input.code === '' ? undefined : letter(input.code);

  return {
    width: w,
    top: frameTop,
    height: full,
    gradients,
    sky: skyMarks,
    layers,
    ...(lettering !== undefined && { lettering }),
    front,
    ...(p.veilOpacity > 0 && {
      veil: { d: rect(-1, frameTop - 1, w + 2, full + 2), fill: p.veil, opacity: p.veilOpacity },
    }),
  };
}
