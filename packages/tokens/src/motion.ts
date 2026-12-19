/** Spring physics, in the shape Reanimated's `withSpring` takes. */
export type Spring = {
  readonly damping: number;
  readonly stiffness: number;
  readonly mass: number;
};

/** Cubic bezier control points, in the shape `Easing.bezier` takes. */
export type Bezier = readonly [number, number, number, number];

export const motion = {
  duration: {
    instant: 80,
    fast: 140,
    base: 220,
    slow: 360,
  },
  easing: {
    standard: [0.2, 0, 0, 1],
    enter: [0, 0, 0, 1],
    exit: [0.3, 0, 1, 1],
  },
  spring: {
    /** Press feedback: tight and quick, no visible overshoot. */
    snappy: { damping: 24, stiffness: 520, mass: 0.7 },
    /** Layout and sheets: settles softly. */
    gentle: { damping: 24, stiffness: 220, mass: 1 },
    /** Playful confirmation: a little overshoot. */
    bouncy: { damping: 15, stiffness: 280, mass: 0.9 },
  },
  /** How far a pressable shrinks while held. */
  pressScale: 0.96,
} as const satisfies {
  duration: Record<string, number>;
  easing: Record<string, Bezier>;
  spring: Record<string, Spring>;
  pressScale: number;
};
