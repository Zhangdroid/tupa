/** Motion and sizes of the glass kit's switches, checkboxes, sliders, tabs and slide to confirm. See `glass.ts` for the shared springs. */
export const glassControls = {
  /** A slider's thumb: a small white pill at rest that opens into a wide lens of clear glass while held. */
  slider: {
    /** The groove, and the thumb at rest and held (pt). */
    track: 12,
    rest: { width: 50, height: 26 },
    lens: { width: 92, height: 45 },
    /** Held, the lens leans back from the value by this much, and keeps this share of itself inside the ends. */
    lead: 8,
    edgeIn: 0.44,
    /** The thumb follows the value on this spring, without a bounce. */
    follow: { omega: 30, zeta: 1 },
    /** Speed stretches it along the track: this much per pt/s, at most `stretchMax`; across it thins by `thin` of that. It eases into a new stretch over `stretchEase` ms. */
    stretchPerSpeed: 2.4e-4,
    stretchMax: 0.04,
    thin: 0.45,
    stretchEase: 60,
    /** A press this far (pt) from the thumb jumps the value there first. */
    grab: 8,
  },
  /** A checkbox under a cap of clear glass that swells when pressed; the tick draws itself. */
  check: {
    size: 22,
    /** The box's corners, × its size (a circle is half). */
    corner: 0.3,
    /** The cap overhangs the box by this much, and swells by `swell` while pressed. */
    cap: 1.2,
    swell: 1.18,
    /** The fill and the tick come in on this spring. */
    fill: { omega: 18, zeta: 1 },
    /** The tick's stroke, × the box. */
    stroke: 0.13,
  },
  tabs: {
    /** A drag starts once the finger has moved this far (pt). */
    dragFrom: 6,
  },
  /** Slide to confirm: drag the thumb to the end; let go early and it springs back. */
  slide: {
    height: 56,
    /** The thumb sits this far in from the track's edge. */
    inset: 4,
    /** Past this share of the track, letting go confirms; the end itself confirms at once. */
    confirmAt: 0.88,
    /** Let go moving forward at least this fast (pt/s) past `flickFrom` of the way, and it confirms. */
    flick: 600,
    flickFrom: 0.5,
    /** The thumb swells evenly while held, and speed stretches it like a drop. */
    swell: 0.12,
    stretchWidth: 0.2,
    stretchHeight: 0.12,
    stretchPerSpeed: 4e-4,
    /** The fill's tail follows the thumb a little behind. */
    tail: { omega: 17, zeta: 0.8 },
    /** The track draws in to a ring around the thumb while the action runs, and opens again. */
    draw: { omega: 13.4, zeta: 1 },
    /** The thumb flies home once the track is open again. */
    home: { omega: 22, zeta: 0.75 },
    /** The chevron bends into a check, and the disc takes the fill's colour. */
    morph: { omega: 20, zeta: 1 },
    dissolve: { omega: 40, zeta: 1 },
    /** The thumb pops as the check appears. */
    pop: 0.12,
    /** The fill is fully shown once it reaches this far (pt) out from under the thumb. */
    fillShown: 6,
    /** The spinner turns once in this many ms while the action runs. */
    spin: 900,
    /** A band of light crosses the label every `shimmer` ms; it is `band` × the label's width. */
    shimmer: 2000,
    band: 0.3,
    /** The label is this dim at rest. */
    dim: 0.45,
  },
} as const;
