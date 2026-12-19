/** Motion and sizes of the glass kit's toasts, date reels, the sweep and rolling numbers. See `glass.ts` for the shared springs. */
export const glassFeedback = {
  /**
   * News that arrives (Toast). The page leans in towards where the toast will
   * stand for `leanIn` ms and lets go over `release` ms while a ripple runs out
   * for `ripple` ms. The toast comes up once the lean is `wait` of the way in,
   * growing from `from` of its size on the dialog's spring, and fading up over
   * `fadeIn` ms.
   */
  toast: {
    lean: 0.975,
    leanIn: 360,
    release: 220,
    wait: 0.5,
    from: 0.8,
    rise: { omega: 16, zeta: 0.6 },
    fadeIn: 200,
    /** It leaves where it stands, a little larger and fading, in `leave` ms. */
    leave: 150,
    leaveScale: 1.03,
    /** A ripple: a ring that runs out from the toast's place as far as `rippleReach` × the screen's width. */
    ripple: 1100,
    rippleReach: 1.15,
    rippleWidth: 22,
    rippleOpacity: 0.5,
    /** The ring runs out along 1 − (1 − k)^curve and fades as (1 − k)^1.2. */
    curve: 2.4,
    hideAfter: 4000,
    /** Toasts pile up behind the newest: each lower one this much smaller and this many points lower. */
    pileScale: 0.05,
    pileOffset: 10,
    pileMax: 3,
    /** An open list: the gap between toasts and the header row above them. */
    gap: 10,
    header: 44,
    /** The pile opening into a list, and closing (ms, on the ease below). */
    open: 450,
    ease: [0.22, 1, 0.36, 1],
    /** A swipe this far, or this fast (pt/s), takes the toast away. */
    swipeOut: 80,
    swipeVelocity: 600,
    swipeLeave: 300,
    /** The toast's corners, its height at the least, and its close button. */
    radius: 22,
    minHeight: 64,
    close: 22,
    width: 360,
  },
  /**
   * A date reel: wheels that turn like a drum through one band. A row turns the
   * drum by `angle` (radians); the drum's radius is `radius` rows, seen from
   * `depth` radii away. A row's opacity is cos(angle)^`fade`. The finger moves
   * `drag` pt for one row. A flick glides on with its speed × e^(−`friction`·t)
   * and lands on the entry it reaches; a wheel let go settles on `land`.
   */
  reel: {
    row: 36,
    angle: (20 * Math.PI) / 180,
    radius: 3.36,
    depth: 4,
    fade: 1.5,
    drag: 42,
    friction: 3,
    land: { omega: 17.5, zeta: 1.04 },
    set: { omega: 12.75, zeta: 1.04 },
    /** Past its ends a wheel follows the finger through a rubber band of `stretch` rows. */
    stretch: 3,
    resistance: 0.5,
    /** Rows drawn on each side of the band. */
    side: 5,
    /** The way in: each wheel this long after the last, turning `intro` rows (one more each), fading for `reveal` ms. */
    stagger: 70,
    intro: 6,
    reveal: 360,
    ease: [0.22, 1, 0.36, 1],
    /** How wide each kind of wheel is, in rows. */
    width: { month: 2.1, day: 1.4, year: 2, hour: 1.4, minute: 1.4, period: 1.6 },
  },
  /**
   * A wave of colour that crosses the screen (Sweep). The page leans in towards
   * where it leaves from (`lean`, in `gather` ms), the wave runs for `run` ms on
   * 1 − (1 − k)^2.4, its wake `wake` × the screen long, and the page lets go
   * over `release` ms. With Reduce Motion the pages cross-fade in `fade` ms.
   */
  sweep: {
    lean: 0.94,
    gather: 420,
    snap: 240,
    run: 1700,
    release: 1200,
    curve: 2.4,
    /** The band's front: a pale line, then its brightest colour; behind it a wake that deepens and thins out. */
    line: 0.03,
    band: 0.12,
    wake: 0.6,
    /** How far the ends of a band from a side trail its middle (× the screen). */
    trail: 0.4,
    fade: 280,
  },
  /**
   * Digits that roll to a new number on drums of 0–9: `step` ms a number,
   * each column `stagger` ms after the one before, on this curve. Neighbours
   * pass smaller (`sideScale`), `sideOffset` em away and dimmer; the digit in
   * the middle shrinks to `centerScale` while it turns. The target pulls back
   * to `anticScale` for `antic` ms, then lands on `land`, a little past its size.
   */
  counter: {
    step: 130,
    stagger: 90,
    ease: [0.35, -0.02, 0.43, 1],
    enter: 120,
    sideScale: 0.7,
    sideOffset: 0.52,
    sideOpacity: 0.17,
    centerScale: 0.9,
    /** The drum angle between two digits (radians), and where a digit is gone (steps from the middle). */
    angle: (50 * Math.PI) / 180,
    fadeEnd: 1.8,
    antic: 100,
    anticScale: 0.94,
    anticLift: 0.125,
    land: { omega: 12.7, zeta: 0.32 },
    clear: 200,
  },
} as const;
