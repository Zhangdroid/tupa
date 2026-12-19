/**
 * Glyphs: the colored, solid symbols for the common kinds of things in a plan
 * (a flight, a meal, a stay). Each has its own hue, drawn as a top-to-bottom
 * gradient with a thin light rim along its upper edge, so it holds up on paper
 * and on frosted glass alike.
 */

export const glyphNames = [
  'flight',
  'food',
  'lodging',
  'activity',
  'transport',
  'place',
  'ideas',
  'note',
  'money',
  'appearance',
  'language',
  'sync',
  'reset',
  'delete',
  'info',
  'map',
  'calendar',
] as const;
export type GlyphName = (typeof glyphNames)[number];

/** A glyph's fill, from its lit top to its shaded bottom. */
export type GlyphPaint = {
  readonly top: string;
  readonly bottom: string;
};

/** Saturated mid-to-deep fills that keep their contrast on light paper. */
const light: Readonly<Record<GlyphName, GlyphPaint>> = {
  flight: { top: '#4F86F0', bottom: '#2448B8' },
  language: { top: '#4F86F0', bottom: '#2448B8' },
  food: { top: '#FF8A4A', bottom: '#D9521F' },
  lodging: { top: '#CC8A4E', bottom: '#8A4E22' },
  reset: { top: '#CC8A4E', bottom: '#8A4E22' },
  activity: { top: '#8E6BF0', bottom: '#5634C0' },
  appearance: { top: '#8E6BF0', bottom: '#5634C0' },
  transport: { top: '#25B8A2', bottom: '#0B7A6E' },
  sync: { top: '#25B8A2', bottom: '#0B7A6E' },
  place: { top: '#F2545A', bottom: '#B8202E' },
  delete: { top: '#F2545A', bottom: '#B8202E' },
  ideas: { top: '#F9B52C', bottom: '#CA650D' },
  note: { top: '#7595BF', bottom: '#455686' },
  info: { top: '#7595BF', bottom: '#455686' },
  money: { top: '#3CBF74', bottom: '#16824A' },
  map: { top: '#3CBF74', bottom: '#16824A' },
  calendar: { top: '#EE6E98', bottom: '#B83462' },
};

/** Lighter fills for dark surfaces and the tinted glass over a sky. */
const dark: Readonly<Record<GlyphName, GlyphPaint>> = {
  flight: { top: '#B4CFFF', bottom: '#5A8FF5' },
  language: { top: '#B4CFFF', bottom: '#5A8FF5' },
  food: { top: '#FFD3A8', bottom: '#FF8E52' },
  lodging: { top: '#F6D0A6', bottom: '#CF8E52' },
  reset: { top: '#F6D0A6', bottom: '#CF8E52' },
  activity: { top: '#DDCEFF', bottom: '#9677F3' },
  appearance: { top: '#DDCEFF', bottom: '#9677F3' },
  transport: { top: '#ADF2E6', bottom: '#2DBFA9' },
  sync: { top: '#ADF2E6', bottom: '#2DBFA9' },
  place: { top: '#FFC0B8', bottom: '#F45F64' },
  delete: { top: '#FFC0B8', bottom: '#F45F64' },
  ideas: { top: '#FFED99', bottom: '#FFB340' },
  note: { top: '#DDEBFF', bottom: '#93A9D7' },
  info: { top: '#DDEBFF', bottom: '#93A9D7' },
  money: { top: '#BDF2CF', bottom: '#45C47B' },
  map: { top: '#BDF2CF', bottom: '#45C47B' },
  calendar: { top: '#FFC9DB', bottom: '#F07AA1' },
};

export const glyph = {
  light,
  dark,
  /** The rim of light along each glyph's upper edge. */
  highlight: '#FFFFFF',
  highlightOpacity: 0.9,
  /** Where the rim fades out, as a share of the glyph's height. */
  highlightReach: 0.45,
  /** Small light marks inside a glyph, such as snow on a peak. */
  detail: 'rgba(255, 255, 255, 0.92)',
  /** Width of the thick strokes (chopsticks, rails, rings) on the 24-point grid. */
  rod: 2.3,
  /** Width of the light rim on the 24-point grid: wider when small, so it still reads. */
  rim: { small: 1.25, regular: 0.9 },
  /** Below this size, in points, a glyph takes the wider rim. */
  smallBelow: 22,
} as const;
