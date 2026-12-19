/** Spacing scale in points. Components pick a step; they never invent a number. */
export const space = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;
export type Space = keyof typeof space;

/** Smallest comfortable touch target (Apple HIG: 44pt). */
export const hitTarget = 44;

/** Heights of buttons, fields and segmented controls, so controls line up in a row. */
export const controlHeight = {
  sm: 34,
  md: 44,
  lg: 50,
} as const;

export const borderWidth = {
  hairline: 0.5,
  thin: 1,
  thick: 2,
  /** Stroke of line icons: airy and precise. */
  icon: 1.45,
} as const;

/** Liquid Glass oblong switch track and pill thumb proportions. */
export const toggle = {
  width: 58,
  height: 30,
  thumb: 24,
  thumbWidth: 36,
} as const;

/** Opacity steps for states that dim content. */
export const opacity = {
  disabled: 0.5,
  pressedOverlay: 0.08,
} as const;

/** Corner radii. Controls are capsules; cards use 28pt continuous squircles. */
export const radius = {
  none: 0,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 28,
  sheet: 32,
  full: 9999,
} as const;
export type Radius = keyof typeof radius;
