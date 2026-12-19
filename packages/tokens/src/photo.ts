/** Black at an opacity, the only ink a scrim uses. */
const shade = (alpha: number) => `rgba(0, 0, 0, ${alpha})`;

/** How dark each part of a photo cover's scrim gets, 0–1. */
const SHADE = {
  /** Behind the status bar and the controls along the top. */
  top: 0.3,
  /** Where the title block starts: white type stays readable on a white photo from here down. */
  title: 0.5,
  /** At the foot of the cover. */
  foot: 0.62,
} as const;

/**
 * Shade laid over a photo cover so white type and glass controls read on any
 * picture, even a white one. Gradients run top to bottom.
 */
export const photoScrim = {
  shade: SHADE,
  headingGradient: `linear-gradient(180deg, ${shade(0.19)} 0%, ${shade(0.48)} 35%, ${shade(0.54)} 53%, ${shade(0.29)} 73%, ${shade(0.06)} 91%, ${shade(0)} 100%)`,
  heroShade: shade(0.54),
  heroGradient: `linear-gradient(180deg, ${shade(0)} 0%, ${shade(0.035)} 14%, ${shade(0.14)} 30%, ${shade(0.31)} 46%, ${shade(0.46)} 62%, ${shade(0.52)} 78%, ${shade(0.54)} 100%)`,
  /** Points above the title block over which the shade rises from clear. */
  rise: 72,
  /** Points from the top edge the top shade covers. */
  topHeight: 140,
  /** From clear to the title shade, eased so it has no visible edge. */
  riseGradient: `linear-gradient(180deg, ${shade(0)} 0%, ${shade(SHADE.title * 0.3)} 45%, ${shade(SHADE.title)} 100%)`,
  /** From the title shade down to the foot of the cover. */
  underGradient: `linear-gradient(180deg, ${shade(SHADE.title)} 0%, ${shade(SHADE.foot)} 100%)`,
  topGradient: `linear-gradient(180deg, ${shade(SHADE.top)} 0%, ${shade(0)} 100%)`,
} as const;
