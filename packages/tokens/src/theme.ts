import { colors, type ColorScheme, type Colors } from './color';
import { depth, type Depth } from './depth';
import { borderWidth, controlHeight, hitTarget, opacity, radius, space, toggle } from './layout';
import { motion } from './motion';
import { skies, type Sky, type SkyName } from './sky';
import { typography, type TextStyle, type TypographyVariant } from './typography';

export type Theme = {
  readonly scheme: ColorScheme;
  readonly sky: Sky;
  readonly color: Colors;
  readonly depth: Depth;
  readonly space: typeof space;
  readonly radius: typeof radius;
  readonly borderWidth: typeof borderWidth;
  readonly opacity: typeof opacity;
  readonly hitTarget: typeof hitTarget;
  readonly controlHeight: typeof controlHeight;
  readonly toggle: typeof toggle;
  readonly typography: Readonly<Record<TypographyVariant, TextStyle>>;
  readonly motion: typeof motion;
};

export type ThemeOptions = {
  readonly scheme: ColorScheme;
  /** The sky over the current trip. Defaults to dusk. */
  readonly sky?: SkyName;
};

export function createTheme({ scheme, sky = 'dusk' }: ThemeOptions): Theme {
  const s = skies[sky];
  return {
    scheme,
    sky: s,
    color: colors(scheme, s),
    depth: depth(scheme, s),
    space,
    radius,
    borderWidth,
    opacity,
    hitTarget,
    controlHeight,
    toggle,
    typography,
    motion,
  };
}
