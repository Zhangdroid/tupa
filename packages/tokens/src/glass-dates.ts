/** Motion and sizes of the glass kit's calendar and date fields. See `glass.ts` for the shared springs. */
export const glassDates = {
  calendar: {
    /** One day: a square this wide and tall, the smallest comfortable touch target. */
    cell: 44,
    /** Weeks shown in every month, so the grid keeps its height from month to month. */
    weeks: 6,
    /** The month's title row, and the round glass buttons that step through months. */
    header: 44,
    nav: 36,
    navIcon: 16,
    /** The row of weekday initials. */
    weekdays: 24,
    /** Space between the header, the weekdays and the grid. */
    gap: 4,
    /** The chosen day's lens of tinted glass sits this far inside its cell. */
    lensInset: 3,
    /** A range's band sits this far inside its cells, top and bottom. */
    bandInset: 5,
    /** Today's mark under its number. */
    todayDot: 4,
    todayDotOffset: 7,
  },
  /** A month changes on a swipe past `share` of the grid's width, or one faster than `velocity` (pt/s). */
  swipe: {
    share: 0.22,
    velocity: 500,
    /** The grid follows the finger this much: 1 keeps the day under it. */
    follow: 1,
    /** Past the first or last month that may show, the grid gives only this share of the drag. */
    edge: 0.25,
    /** Vertical movement past this many points gives the swipe up (pt). */
    fail: 14,
    /** The swipe starts once the finger has moved this far sideways (pt). */
    start: 10,
  },
  spring: {
    /** The lens gliding from the day it was on to the new one. */
    lens: { omega: 15, zeta: 0.72 },
    /** A lens coming into being where there was none, from `appearFrom` of its size. */
    appear: { omega: 18, zeta: 0.62 },
    appearFrom: 0.55,
    /** The next month sliding in, and the last one sliding out. */
    page: { omega: 17, zeta: 0.92 },
    /** A range's band running out from its first day to its last. */
    band: { omega: 13, zeta: 0.86 },
  },
  /** With Reduce Motion, months and the lens cross-fade over this long (ms). */
  fade: 180,
  /** A date field: its control, and the panel the calendar opens in. */
  field: {
    height: 48,
    glyph: 20,
    chevron: 16,
    /** The panel stays this long after the last day is picked, so the choice shows before it closes (ms). */
    closeAfter: 280,
    panelPadding: 10,
    panelRadius: 28,
    /** The panel's gap from its control. */
    offset: 8,
  },
} as const;
