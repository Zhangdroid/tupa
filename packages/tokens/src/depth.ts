import type { ColorScheme } from './color';
import type { Sky } from './sky';

export type Elevation = 'none' | 'sm' | 'md' | 'lg';

type Level = {
  /** How far the key shadow falls, before the sun's angle stretches it. */
  readonly fall: number;
  readonly blur: number;
  /** Negative spread keeps the shadow tucked under the surface. */
  readonly spread: number;
  readonly opacity: number;
  /** A tight shadow right under the edge that seats the surface on the page. */
  readonly contact: number;
};

const levels: Readonly<Record<Exclude<Elevation, 'none'>, Level>> = {
  sm: { fall: 1.5, blur: 6, spread: -1, opacity: 0.045, contact: 0.035 },
  md: { fall: 4, blur: 16, spread: -4, opacity: 0.065, contact: 0.03 },
  lg: { fall: 10, blur: 28, spread: -8, opacity: 0.11, contact: 0.03 },
};

export type Depth = {
  /** Shadow color as `r, g, b`: tinted by the sky by day, near black at night. */
  readonly ink: string;
  /** Horizontal lean of shadows, -1 to 1: they fall away from the sun. */
  readonly lean: number;
  /** Shadows lengthen as the sun gets lower. */
  readonly length: number;
  readonly scheme: ColorScheme;
};

export function depth(scheme: ColorScheme, sky: Sky): Depth {
  return {
    ink: scheme === 'light' ? sky.shadowInk : '0, 0, 0',
    lean: (0.5 - sky.sun.x) * 2,
    length: 0.75 + sky.sun.y * 0.6,
    scheme,
  };
}

/**
 * Feather-light cast shadow: a whisper of directional lift plus a crisp contact
 * shadow so surfaces feel weightless rather than heavy. Runs as a worklet.
 */
export function castShadow(
  d: Depth,
  elevation: Elevation,
  press = 0,
  /** Shadow color as `r, g, b` instead of the sky's ink, for colored fills. */
  tint?: string,
): string {
  'worklet';
  if (elevation === 'none') return 'none';
  const level = levels[elevation];
  const k = d.scheme === 'dark' ? 2.0 : 1;
  const fall = level.fall * d.length * (1 - 0.55 * press);
  const x = d.lean * fall * 0.3;
  const blur = level.blur * (1 - 0.35 * press);
  const ink = tint ?? d.ink;
  const opacity = Math.min(0.28, level.opacity * k * (tint ? 1.25 : 1));
  return [
    `${x.toFixed(2)}px ${fall.toFixed(2)}px ${blur.toFixed(1)}px ${level.spread}px rgba(${ink}, ${opacity.toFixed(3)})`,
    `0px 1px 2px 0px rgba(${d.ink}, ${(level.contact * k).toFixed(3)})`,
  ].join(', ');
}

/**
 * Quiet top catchlight + feather-light cast shadow for tactile controls.
 */
export function sculptShadow(
  d: Depth,
  elevation: Elevation,
  rimTop: string,
  _rimBottom: string,
  press = 0,
  tint?: string,
): string {
  'worklet';
  const cast = castShadow(d, elevation, press, tint);
  const topWidth = (0.75 - 0.35 * press).toFixed(2);
  const bevel = `inset 0px ${topWidth}px 0px 0px ${rimTop}`;
  return cast === 'none' ? bevel : `${bevel}, ${cast}`;
}
