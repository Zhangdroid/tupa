import { tokens } from '../../tokens/generated/tokens.js';
import { clamp, mix } from './motion.js';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

let dark = false;
let accent = tokens.color.accent;

export const isDark = () => dark;
export const setDark = (value) => {
  dark = value;
};

/** Picks the value for the current color scheme. */
export const scheme = (light, night) => (dark ? night : light);

/** Changes the accent of every control. An app calls this once with its own color. */
export const setAccent = (pair) => {
  accent = pair;
  const { style } = document.documentElement;
  style.setProperty('--t-accent', `light-dark(${pair.light}, ${pair.dark})`);
  if (pair.textLight) {
    style.setProperty('--t-accent-text', `light-dark(${pair.textLight}, ${pair.textDark})`);
  }
};

export const colors = {
  accent: () => rgb(scheme(accent.light, accent.dark)),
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
  panel: () => ({
    tint: scheme([0.965, 0.968, 0.96, 0.68], [1, 1, 1, 0.06]),
    frost: 3,
    bz: 10,
    h: 0,
    sh: scheme(0.19, 0.46),
    shB: 32,
    rim: 0,
    sat: 1,
  }),
  /** Surfaces that float over content: toolbar, menu, sheet, toast. */
  bar: () => ({
    tint: scheme([0.955, 0.96, 0.955, 0.6], [0.13, 0.14, 0.15, 0.55]),
    ad: 0.3,
    frost: 1.8,
    bz: 16,
    h: 13,
    base: 2,
    sh: scheme(0.1, 0.3),
    shB: 26,
    rim: scheme(0.05, 0.08),
    sat: 1.1,
  }),
  button: () => ({
    tint: scheme([0.05, 0.08, 0.1, 0.065], [1, 1, 1, 0.1]),
    frost: 1,
    bz: 12,
    h: 0,
    sh: 0,
    rim: scheme(0, 0.05),
    sat: 1,
  }),
  primary: () => ({ tint: [...colors.ink(), 0.97], frost: 0, bz: 12, h: 0, sh: 0, rim: 0 }),
  field: () => ({ inset: 1, tint: scheme([0.05, 0.08, 0.1, 0.06], [0, 0, 0, 0.26]) }),
  track: () => ({ inset: 1, tint: scheme([0.05, 0.08, 0.1, 0.085], [0, 0, 0, 0.34]) }),
  dot: () => ({ tint: [...colors.accent(), 0.98], frost: 0, bz: 8, h: 0, sh: 0, rim: 0 }),
  highlight: (opacity = 1) => ({
    tint: scheme([0, 0.05, 0.08, 0.11 * opacity], [1, 1, 1, 0.16 * opacity]),
    frost: 0,
    bz: 8,
    h: 0,
    rim: 0,
    sat: 1,
  }),
};

export const grow = ([x, y, width, height, radius], by) => [
  x - by,
  y - by,
  width + 2 * by,
  height + 2 * by,
  radius + by,
];

/** The selected part of a control: almost solid at rest, clear glass while `lifted` is 1. */
export const lens = (shape, lifted, options = {}) => {
  const up = clamp(lifted, 0, 1.15);
  return {
    s: [grow(shape, up * (options.out ?? 5))],
    tint: [
      ...(options.color || scheme([0.985, 0.985, 0.975], [0.3, 0.315, 0.335])),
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
