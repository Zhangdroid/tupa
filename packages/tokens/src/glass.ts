import type { Spring } from './motion';

/**
 * A damped spring as speed and damping: `omega` in rad/s, `zeta` the damping
 * ratio (below 1 it overshoots, 1 lands without a bounce). This is how the
 * glass kit names its springs; `spring()` turns one into Reanimated's shape.
 */
export type GlassSpring = { readonly omega: number; readonly zeta: number };

/** Reanimated's spring physics for a speed and damping: unit mass, k = ω², c = 2ζω. */
export function spring(s: GlassSpring): Spring {
  'worklet';
  return { stiffness: s.omega * s.omega, damping: 2 * s.zeta * s.omega, mass: 1 };
}

/** A spring by its period (seconds) and bounce (0 none, towards 1 more), as iOS names them. */
export function periodSpring(period: number, bounce: number): GlassSpring {
  'worklet';
  return { omega: (2 * Math.PI) / period, zeta: 1 - bounce };
}

/**
 * Every motion of the glass kit. The look lives in these numbers: tune them
 * here, never in a component.
 */
export const glass = {
  spring: {
    /** A press settling in, and a lens growing under the finger. */
    press: { omega: 16, zeta: 0.6 },
    /** Width and height swell on different springs, so the glass wobbles like a drop. */
    swellX: { omega: 17, zeta: 0.42 },
    swellY: { omega: 12, zeta: 0.34 },
    /** A droplet separating from its body: slow, one small overshoot. */
    dropletOut: { omega: 5, zeta: 0.72 },
    /** A droplet melting back in. */
    dropletIn: { omega: 13, zeta: 0.7 },
    /** A row of droplets budding off: the body pulling back, a droplet going out, all going back in. */
    budBody: { omega: 9, zeta: 0.6 },
    budOut: { omega: 10.8, zeta: 0.75 },
    budIn: { omega: 31.46, zeta: 1 },
    /** A lens sliding to the newly chosen option. */
    slide: { omega: 14, zeta: 0.75 },
    /** A dragged lens following the finger. */
    drag: { omega: 40, zeta: 0.999 },
    /** A thumb flung back to where it started. */
    snapBack: { omega: 18, zeta: 0.55 },
    /** Content that lands: a toast, a card that rises. */
    arrive: { omega: 10, zeta: 0.8 },
  },
  /** Glass that merges when near: the distance (pt) at which two bodies start to melt into one. */
  cohesion: {
    spacing: 12,
  },
  /** A droplet that splits off a body: the gap between them, × the body's height. */
  droplet: {
    gap: 0.25,
  },
  /** A row of droplets let out of a body's end one after another (ms). */
  bud: {
    wait: 117,
    lead: 50,
    stagger: 20,
    seed: 0.35,
    overshoot: 0.06,
  },
} as const;

export type GlassMotion = typeof glass;
