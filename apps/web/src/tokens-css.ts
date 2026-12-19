// Turns @tupa/tokens into CSS custom properties, so the website wears the
// same Local Light as the apps and changes with them. Runs at build time; the
// Astro config puts the result at the top of src/styles/site.css.

import {
  borderWidth,
  castShadow,
  controlHeight,
  createTheme,
  fontFamilies,
  glyph,
  glyphNames,
  hitTarget,
  motion,
  radius,
  skies,
  space,
  typography,
  type ColorScheme,
  type FontRole,
  type SkyName,
} from '@tupa/tokens';

/** The sky whose accent the site wears: day, the lake blue of the app icon's sky. */
export const SITE_SKY: SkyName = 'day';

/** Browser points are CSS pixels; type is in rem so it follows the reader's text size. */
const ROOT_FONT_SIZE = 16;

/** Weights of the Gabarito instances that tooling/fonts/build.py cuts for each role. */
export const FONT_WEIGHTS: Readonly<Record<FontRole, number>> = {
  display: 800,
  text: 400,
  strong: 600,
};
const ROLES = Object.keys(FONT_WEIGHTS) as FontRole[];

const FONT_STACK = [
  '"Gabarito"',
  'ui-sans-serif',
  'system-ui',
  '-apple-system',
  '"Segoe UI"',
  '"PingFang SC"',
  '"Hiragino Sans"',
  '"Noto Sans CJK SC"',
  'sans-serif',
].join(', ');

type Vars = [name: string, value: string][];

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const px = (n: number) => `${n}px`;
const rem = (n: number) => `${Math.round((n / ROOT_FONT_SIZE) * 10000) / 10000}rem`;
const em = (n: number) => `${Math.round(n * 1000) / 1000}em`;

/** Flattens nested token objects into `--prefix-a-b` variables. */
function flatten(prefix: string, value: unknown, format: (n: number) => string): Vars {
  if (typeof value === 'number') return [[prefix, format(value)]];
  if (typeof value === 'string') return [[prefix, value]];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    flatten(`${prefix}-${kebab(key)}`, inner, format),
  );
}

function schemeVars(scheme: ColorScheme): Vars {
  const { color, depth: d } = createTheme({ scheme, sky: SITE_SKY });
  return [
    ...flatten('--color', color, String),
    ...glyphNames.flatMap((name): Vars => [
      [`--glyph-${name}-top`, glyph[scheme][name].top],
      [`--glyph-${name}-bottom`, glyph[scheme][name].bottom],
    ]),
    ['--shadow-sm', castShadow(d, 'sm')],
    ['--shadow-md', castShadow(d, 'md')],
    ['--shadow-lg', castShadow(d, 'lg')],
  ];
}

function skyVars(): Vars {
  const sky = skies[SITE_SKY];
  const stops = sky.gradient.map(([color, offset]) => `${color} ${Math.round(offset * 100)}%`);
  return [
    ['--sky-gradient', `linear-gradient(180deg, ${stops.join(', ')})`],
    ['--sky-sun-x', `${Math.round(sky.sun.x * 100)}%`],
    ['--sky-sun-y', `${Math.round(sky.sun.y * 100)}%`],
    ['--sky-sun-size', px(sky.sun.size)],
    ['--sky-sun-color', sky.sun.color],
    ['--sky-sun-glow', sky.sun.glow],
    ['--sky-glint', sky.glint],
    ['--sky-stars', String(sky.stars)],
    ['--sky-land-far', sky.land[0]],
    ['--sky-land-middle', sky.land[1]],
    ['--sky-land-near', sky.land[2]],
    ['--sky-water', sky.water],
  ];
}

function typeVars(): Vars {
  return Object.entries(typography).flatMap(([variant, style]): Vars => {
    const name = `--type-${kebab(variant)}`;
    const role = ROLES.find((r) => fontFamilies[r] === style.fontFamily) ?? 'text';
    return [
      [`${name}-size`, rem(style.fontSize)],
      [`${name}-line`, rem(style.lineHeight)],
      [`${name}-tracking`, em(style.letterSpacing / style.fontSize)],
      [`${name}-weight`, String(FONT_WEIGHTS[role])],
      [`${name}-transform`, style.textTransform],
    ];
  });
}

function layoutVars(): Vars {
  return [
    ...flatten('--space', space, px),
    ...flatten('--radius', radius, px),
    ...flatten('--border', borderWidth, px),
    ...flatten('--control-height', controlHeight, px),
    ['--hit-target', px(hitTarget)],
    ...flatten('--duration', motion.duration, (n) => `${n}ms`),
    ...Object.entries(motion.easing).map(([name, b]): [string, string] => [
      `--ease-${name}`,
      `cubic-bezier(${b.join(', ')})`,
    ]),
    ['--press-scale', String(motion.pressScale)],
    ['--glyph-highlight', glyph.highlight],
    ['--glyph-highlight-opacity', String(glyph.highlightOpacity)],
    ['--glyph-detail', glyph.detail],
    ['--font-family', FONT_STACK],
  ];
}

const block = (selector: string, vars: Vars, indent = '') =>
  `${indent}${selector} {\n${vars.map(([n, v]) => `${indent}  ${n}: ${v};`).join('\n')}\n${indent}}`;

/**
 * The whole token sheet: the font face, then light values on :root and dark
 * ones under prefers-color-scheme. `fontUrl` is where the Gabarito file is
 * served from, relative to the stylesheet.
 */
export function tokensCss(fontUrl: string): string {
  return [
    '/* Generated from @tupa/tokens by apps/web/src/tokens-css.ts. Do not edit. */',
    `@font-face {\n  font-family: 'Gabarito';\n  font-style: normal;\n  font-display: swap;\n  font-weight: 400 900;\n  src: url('${fontUrl}') format('woff2');\n  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;\n}`,
    block(':root', [
      ['color-scheme', 'light dark'],
      ...layoutVars(),
      ...typeVars(),
      ...skyVars(),
      ...schemeVars('light'),
    ]),
    `@media (prefers-color-scheme: dark) {\n${block(':root', schemeVars('dark'), '  ')}\n}`,
    '',
  ].join('\n\n');
}
