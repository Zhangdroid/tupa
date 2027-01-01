import { tokens } from '../../../../shared/design/tokens/generated/tokens';
import { clamp, mix } from './motion';

/** Left, top, width, height and corner radius in viewport pixels. */
export type Shape = [x: number, y: number, width: number, height: number, radius: number];
export type Rgb = [number, number, number];

/** How a surface looks. The comment above `materials` explains the fields. */
export interface Material {
  tint: number[];
  ad?: number;
  frost?: number;
  bz?: number;
  h?: number;
  base?: number;
  ch?: number;
  mag?: number;
  sh?: number;
  shB?: number;
  rim?: number;
  sat?: number;
  inset?: 1;
}

/** One body of glass in one frame. Up to three shapes merge into one another. */
export interface GlassItem extends Material {
  s: Shape[];
  /** Distance over which the shapes merge. */
  k?: number;
  op?: number;
  glow?: number;
  /** Liquid that fills the body up to `x`, with its slope, wave phase and color. */
  lq?: { x: number; s: number; p: number; c: Rgb };
  /** Nothing is drawn outside this shape. */
  clip?: Shape;
}

const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16) / 255;
export const rgb = (hex: string): Rgb => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];

const WARM_WHITE = tokens.color.onAccent.light;

let dark = false;
let accent: { light: string; dark: string } = tokens.color.accent;
let onAccent: { light: string; dark: string } = tokens.color.onAccent;

export const isDark = () => dark;
export const setDark = (value: boolean) => {
  dark = value;
};

/**
 * How much of a photo a card over it hides, or undefined without a photo. A brighter photo has a
 * stronger shade and thicker cards, so that quiet text on them keeps its contrast of 4.5.
 */
let cover: number | undefined;
export const coverOf = (strength: number) => Math.min(0.78, Math.max(0.52, strength + 0.02));
export const setOnPhoto = (strength: number | undefined) => {
  cover = strength === undefined ? undefined : coverOf(strength);
};

/** Picks the value for the current color scheme. */
export const scheme = <T>(light: T, night: T): T => (dark ? night : light);

export interface Accent {
  light: string;
  dark: string;
  onLight?: string;
  onDark?: string;
  /** The accent as text, when the accent itself is too light or dark to read. */
  textLight?: string;
  textDark?: string;
}

/**
 * Changes the accent of every control. The default is black and white.
 * `onLight` and `onDark` color what sits on the accent (tick, switch thumb), warm white unless given.
 */
export const setAccent = (pair: Accent) => {
  const { onLight = WARM_WHITE, onDark = WARM_WHITE } = pair;
  accent = pair;
  onAccent = { light: onLight, dark: onDark };
  const { style } = document.documentElement;
  style.setProperty('--t-accent', `light-dark(${pair.light}, ${pair.dark})`);
  style.setProperty('--t-on-accent', `light-dark(${onLight}, ${onDark})`);
  if (pair.textLight && pair.textDark) {
    style.setProperty('--t-accent-text', `light-dark(${pair.textLight}, ${pair.textDark})`);
  }
};

export const colors = {
  accent: () => rgb(scheme(accent.light, accent.dark)),
  onAccent: () => rgb(scheme(onAccent.light, onAccent.dark)),
  warmWhite: () => rgb(WARM_WHITE),
  ink: () => rgb(scheme(tokens.color.ink.light, tokens.color.ink.dark)),
  dangerFill: () => rgb(scheme(tokens.color.dangerFill.light, tokens.color.dangerFill.dark)),
};

/*
 * Material fields: tint (rgb and opacity), ad (extra tint over a contrasting backdrop), frost (blur),
 * bz (bevel width), h (glass height, which drives refraction), sh and shB (shadow strength and size),
 * rim (edge line), sat (saturation), ch (color dispersion), inset (recessed, no refraction).
 */
export const materials = {
  /** Cards: matte, no edge line, separated by a soft shadow. */
  panel: (): Material => ({
    tint: cover
      ? // Dark glass in both schemes: the place stays visible through it.
        [0.07, 0.088, 0.083, cover]
      : scheme([0.972, 0.968, 0.948, 0.68], [1, 1, 1, 0.06]),
    frost: cover ? 4 : 3,
    bz: 10,
    h: 0,
    sh: scheme(0.085, 0.24),
    shB: 44,
    rim: cover ? 0.05 : 0,
    sat: cover ? 1.3 : 1,
  }),
  /** Surfaces that float over content: toolbar, menu, sheet, toast. */
  bar: (): Material => ({
    tint: scheme([0.963, 0.96, 0.942, 0.6], [0.12, 0.145, 0.137, 0.55]),
    ad: 0.3,
    frost: 1.8,
    bz: 16,
    h: 13,
    base: 2,
    sh: scheme(0.085, 0.26),
    shB: 30,
    rim: scheme(0.05, 0.08),
    sat: 1.1,
  }),
  button: (): Material => ({
    tint: scheme([0.06, 0.11, 0.095, 0.065], [1, 1, 1, 0.1]),
    frost: 1,
    bz: 12,
    h: 0,
    sh: 0,
    rim: scheme(0, 0.05),
    sat: 1,
  }),
  primary: (): Material => ({
    tint: [...colors.ink(), 0.97],
    frost: 0,
    bz: 12,
    h: 0,
    sh: 0,
    rim: 0,
  }),
  field: (): Material => ({ inset: 1, tint: scheme([0.06, 0.11, 0.095, 0.06], [0, 0, 0, 0.26]) }),
  track: (): Material => ({ inset: 1, tint: scheme([0.06, 0.11, 0.095, 0.085], [0, 0, 0, 0.34]) }),
  dot: (): Material => ({ tint: [...colors.accent(), 0.98], frost: 0, bz: 8, h: 0, sh: 0, rim: 0 }),
  highlight: (opacity = 1): Material => ({
    tint: scheme([0, 0.05, 0.08, 0.11 * opacity], [1, 1, 1, 0.16 * opacity]),
    frost: 0,
    bz: 8,
    h: 0,
    rim: 0,
    sat: 1,
  }),
};

export const grow = ([x, y, width, height, radius]: Shape, by: number): Shape => [
  x - by,
  y - by,
  width + 2 * by,
  height + 2 * by,
  radius + by,
];

/** The selected part of a control: almost solid at rest, clear glass while `lifted` is 1. */
export const lens = (
  shape: Shape,
  lifted: number,
  options: {
    out?: number;
    color?: Rgb;
    opacity?: number;
    bz?: number;
    h?: number;
    mag?: number;
  } = {},
): GlassItem => {
  const up = clamp(lifted, 0, 1.15);
  return {
    s: [grow(shape, up * (options.out ?? 5))],
    tint: [
      ...(options.color || scheme([0.986, 0.98, 0.957], [0.29, 0.325, 0.308])),
      mix(
        options.opacity ?? scheme(0.97, 0.92),
        options.color ? 0.6 : scheme(0.12, 0.05),
        clamp(up),
      ),
    ],
    frost: 0,
    bz: mix(9, options.bz ?? 19, up),
    h: (options.h ?? 17) * up,
    base: 3 * up,
    ch: 0.03 * up,
    mag: (options.mag ?? 0.08) * up,
    sh: mix(scheme(0.1, 0.22), scheme(0.12, 0.3), up),
    shB: mix(7, 15, up),
    rim: mix(0, scheme(0.5, 0.32), up),
    sat: 1,
  };
};
