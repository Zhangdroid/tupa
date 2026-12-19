import type { Bezier } from './motion';

/** The quick ease the kit's labels and droplets travel on. */
const swapEase: Bezier = [0.2, 0.8, 0.2, 1];

/** Motion and sizes of the glass kit's buttons, action buttons, button groups and badges. See `glass.ts` for the shared springs. */
export const glassButtons = {
  /** A glass button at each size: its height, the padding at its ends, the gap beside an icon and the icon's size (pt). */
  button: {
    sm: { height: 32, padX: 16, gap: 6, icon: 14 },
    md: { height: 40, padX: 20, gap: 8, icon: 16 },
    lg: { height: 48, padX: 24, gap: 8, icon: 18 },
  },
  /** A label or an icon that changes comes in out of a fade, a little smaller, over `ms`. */
  swap: { ms: 380, from: 0.9, ease: swapEase },
  /** One turn of a spinner (ms). */
  spinner: 800,
  /**
   * The action button. At rest its arrow floats apart as a droplet as tall as the button: the
   * body keeps `apart` pt free at its end for it; merged, just `merged` pt for the icon.
   */
  action: {
    sm: { height: 32, padStart: 16, apart: 52, merged: 30, icon: 14 },
    md: { height: 40, padStart: 20, apart: 65, merged: 36, icon: 16 },
    lg: { height: 48, padStart: 24, apart: 78, merged: 42, icon: 18 },
    /** How near the droplet and the body come before they melt, × the height: under the gap between them, so they stand apart at rest. */
    melt: 0.15,
    /** Merged, the icon sits this far in from where the droplet's centre was (pt). */
    mergedShift: 3,
    /** A label that changes comes in letter by letter: each over `ms`, `gap` ms after the one before. */
    letter: { ms: 250, gap: 10 },
    /** Labels longer than this come in as one piece. */
    spellUpTo: 24,
    /** A label in one piece rises in over this long (ms). */
    rise: 250,
    /** The check draws itself over this long (ms). */
    check: 540,
    /** The label box and the droplet's room spring to their new width over `ms`. */
    width: { ms: 300, ease: swapEase },
  },
  /**
   * A group of buttons in one body of glass. `pad` is the body's padding, `item` an item's
   * height, `padX` its padding at each end, `gap` between its icon and its word, `rule` the
   * height of a separator, `stacked` the body's corners when the items are stacked.
   */
  group: {
    sm: { pad: 2, item: 28, padX: 12, gap: 6, icon: 14, rule: 14, stacked: 16 },
    md: { pad: 4, item: 32, padX: 14, gap: 8, icon: 16, rule: 16, stacked: 20 },
    lg: { pad: 4, item: 40, padX: 18, gap: 8, icon: 18, rule: 20, stacked: 24 },
    /** Space between groups of a group (pt). */
    between: 8,
    /** A word a finger brought stays this long after the finger lifts (ms). */
    revealHold: 1200,
    /** The word comes in over this long (ms). */
    reveal: 300,
    /** How strongly a separator and the group's plain words show (0–1 of the ink). */
    ruleAlpha: 0.2,
    textAlpha: 0.7,
  },
  /** A badge whose text flows through the lens. */
  badge: {
    height: 22,
    width: 64,
    /** Loops of the text per second. */
    loops: 0.4,
    /** Space around each word, and the square between two words (pt). */
    gap: 12,
    dot: 4,
    /** How far in from each end the words fade into the rim (pt). */
    fade: 10,
  },
  /** An icon button's default diameter, and its icon as a share of it. */
  iconButton: { size: 40, icon: 0.45 },
  /** A chip's icon (pt). */
  chip: { icon: 14 },
} as const;
