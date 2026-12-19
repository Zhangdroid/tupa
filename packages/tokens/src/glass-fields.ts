/** Motion and sizes of the glass kit's fields, cards, dialogs and the accordion. See `glass.ts` for the shared springs. */
export const glassFields = {
  /** A field's answer to a value that fails its check: these steps of x (pt) over `ms`, each step easing in. */
  shake: {
    x: [0, -2, 2, -2, 2, 0],
    ms: 200,
  },
  /**
   * The message under a field that fails: a pill that rises in from below, a little small, on a
   * spring with a small bounce, stays `hideAfter` ms, then goes up, larger, and out.
   */
  fieldMessage: {
    from: { y: 20, scale: 0.9 },
    spring: { omega: 26.18, zeta: 0.8 },
    hideAfter: 2000,
    leave: { y: -20, scale: 1.4, ms: 300 },
    fade: 150,
    /** Where the pill floats: this far under the field's bottom edge (pt). */
    offset: 4,
    light: { fill: 'rgba(206, 44, 60, 0.12)', text: '#A12D39' },
    dark: { fill: 'rgba(255, 92, 108, 0.16)', text: '#FFA3AC' },
  },
  /** The droplet of a field's clear button: out while there is text, melted in when there is none. */
  fieldDroplet: {
    /** The field's body ends this far before its end while the droplet is out, × the field's height. */
    apart: 1.25,
    /** The text's room closes over this long (ms). */
    room: 300,
    /** The cross comes in out of a blur once the droplet has pinched off, and goes at once. */
    iconIn: 300,
    iconInDelay: 150,
    iconOut: 150,
    iconFrom: 0.4,
    iconOpacity: 0.7,
  },
  /** A search field: layers bud off its end as droplets when left empty, and it grows down into its results. */
  search: {
    height: 48,
    gap: 8,
    /** The field keeps at least this much of itself when its droplets are out. */
    bodyMin: 120,
    droplets: 4,
    /** How long the empty, focused field waits before its layers bud off (ms). */
    layersAfter: 2000,
    /** Typed in while its droplets are out, the field takes them back first: it opens this much later (ms). */
    meltMs: 91,
    /** The text's room follows the field's end over this long as the droplets go out, and back in. */
    rowMs: 500,
    rowBackMs: 248,
    /** A droplet's icon shows from `iconFrom` of its way out and is all there at `iconTo`, growing from `iconScale`. */
    iconFrom: 0.7,
    iconTo: 0.99,
    iconScale: 0.4,
    /** The others start this share of the way from the first droplet's place to their own. */
    from: 0.5,
    /** A droplet comes out at `seed` × its size and is full size `grown` of the way out (each later one `grownStep` later). */
    seed: 0.35,
    grown: 0.55,
    grownStep: 0.05,
    /** The field's height opening into its results and shutting over them (a spring with some weight). */
    opening: { mass: 7, stiffness: 586, damping: 132 },
    closing: { mass: 4, stiffness: 307, damping: 132 },
    quickOpening: { mass: 1, stiffness: 545, damping: 47 },
    quickClosing: { mass: 1, stiffness: 841, damping: 58 },
    quickRowMs: 250,
    quickRowBackMs: 200,
    /** The list is no taller than this (pt); more scrolls inside it. */
    listMax: 320,
    row: 44,
    chip: 28,
  },
  /** The page laid over the foot of the sky: its shadow falls upward. */
  sheet: {
    shadow: {
      light: '0px -10px 30px -12px rgba(0, 0, 0, 0.14), 0px -1px 4px 0px rgba(0, 0, 0, 0.04)',
      dark: '0px -10px 30px -12px rgba(0, 0, 0, 0.6), 0px -1px 4px 0px rgba(0, 0, 0, 0.3)',
    },
  },
  /** A pill that opens into a card (Accordion): width and height together, on one curve. */
  accordion: {
    pill: 56,
    radius: 28,
    gap: 12,
    padding: 28,
    /** The card is never wider than this, and leaves this much of the accordion's width beside it. */
    cardMax: 400,
    cardInset: 80,
    ease: [0.645, 0.045, 0.355, 1],
    open: 450,
    close: 450,
    quickOpen: 300,
    quickClose: 250,
    /** The label leaves at once, a tenth smaller, and comes back once the card has mostly shrunk. */
    labelOut: 150,
    labelScale: 0.9,
    labelIn: 300,
    labelInDelay: 200,
    quickLabelIn: 150,
    quickLabelInDelay: 150,
    /** The content arrives once the card has room for it, rising; it leaves fast. */
    contentIn: 400,
    contentDelay: 150,
    contentOut: 150,
    quickContentIn: 200,
    quickContentDelay: 100,
    quickContentOut: 120,
    contentRise: 16,
    /** The up, down and close buttons show only while a card is open. */
    controlIn: 250,
    controlOut: 150,
    controlScale: 0.9,
    control: 40,
  },
  /** A pane that rises over the page (Dialog): up from a little small, past its size, then settled. */
  dialog: {
    dim: 0.3,
    dimIn: 200,
    dimOut: 150,
    from: 0.92,
    rise: { omega: 16, zeta: 0.6 },
    fadeIn: 200,
    /** Closing: it sinks a little and goes, in a quarter of the time. */
    to: 0.97,
    out: 150,
    outEase: [0.23, 1, 0.32, 1],
    width: 448,
    alertWidth: 320,
    margin: 16,
    /** The title and message sit further in from the edge than the buttons. */
    inset: 22,
    top: 23,
    actionInset: 14,
    actionHeight: 48,
    actionGap: 10,
    /** The pane's corners: the buttons' grown by the space around them. */
    radius: 38,
    icon: 48,
    pressScale: 0.97,
    shadow: {
      light: '0px 28px 70px 0px rgba(0, 0, 0, 0.16)',
      dark: '0px 28px 70px 0px rgba(0, 0, 0, 0.5)',
    },
  },
} as const;
