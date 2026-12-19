/** Motion and sizes of the glass kit's select, dropdown menu, popover and menu. See `glass.ts` for the shared springs. */
export const glassPopups = {
  /** The control that opens a popup, and the surface it opens into. */
  trigger: { height: 48, iconSize: 16 },
  panel: {
    /** Corners of a list or menu, and the space around its rows. */
    radius: 24,
    padding: 6,
    /** The gap between a control and the list that swells out of it. */
    offset: 12,
    /** The gap between a control and the menu its glass grows into. */
    menuOffset: 8,
    minWidth: 176,
    maxWidth: 288,
    maxHeight: 288,
    /** Kept free between a popup and the edges of the screen. */
    margin: 8,
  },
  row: { height: 44, radius: 16, iconSize: 16 },
  popover: { width: 288, radius: 26, padding: 16, pressedDim: 0.7 },
  /**
   * A popup (Select, Dropdown Menu) that swells out of its control as one body of
   * glass and holds on by a neck that thins and snaps; closing plays it backwards.
   */
  gooey: {
    open: { omega: 11, zeta: 1 },
    close: { omega: 26, zeta: 1 },
    /** The panel lets go of its control once it is this far open (0–1). */
    detachAt: 0.1,
    /** The neck holding on, and letting go. */
    attach: { omega: 28, zeta: 1 },
    snap: { omega: 5.6, zeta: 1 },
    /** While attached the panel's near edge leans back this far towards its control (pt). */
    neckPull: 11,
    /** Glass nearer than this melts into one body: a little under `panel.offset`, so the neck snaps before the panel lands. */
    neckSpacing: 10,
    /** The panel's near edge has reached its place this far through the opening. */
    nearEdge: 0.3,
    /** The panel starts this wide, × its control's width. */
    startWidth: 0.3,
    /** The control sags towards the panel while attached (pt), and thins by `sagThin` pt each side. */
    sag: 6,
    sagThin: 1.5,
    /** Options arrive once the panel is this far open, each `itemsGap` ms after the last (eight at most), fading and rising over `itemsFade` ms. */
    itemsAt: 0.85,
    itemsGap: 60,
    itemsFade: 220,
    itemsRise: 6,
    itemsStaggered: 7,
    /** Closing, the list is gone this long (ms) after the close begins, ahead of the glass. */
    listOut: 70,
  },
  /** A control that becomes its surface (Popover), as two sides on two springs and what follows calmly. */
  morph: {
    open: { omega: 30, zeta: 1 },
    cross: { omega: 16, zeta: 0.58 },
    calm: { omega: 12, zeta: 1 },
    close: { omega: 14, zeta: 1 },
    /** At the press the control is thrown (`kick` ÷ `weight`, by `throw` pt a unit) and swings back. */
    swing: { omega: 17.5, zeta: 0.6 },
    weight: 8,
    kick: 8,
    throw: 80,
    /** The surface comes out this long after the press (ms), and comes into place from `drop` pt away after `dropDelay`. */
    openDelay: 100,
    drop: 60,
    dropDelay: 200,
    dropSpring: { omega: 9, zeta: 1 },
    /** Corners stay round until the calm follow is this far; the content is in focus once it is `contentFade` far. */
    cornersFrom: 0.3,
    contentFade: 0.75,
    /** Closing, the content is gone this long (ms) after the close begins. */
    closeFade: 120,
    /** The content never stretches more than this one way against the other. */
    maxStretch: 1.06,
    /** The control's label is gone once the surface is this far out. */
    labelOut: 0.05,
    /** The control's glass turns to the card's over this long (s). */
    frost: 0.25,
  },
  /** A control whose glass grows into a menu, as iOS context menus do (periods in seconds and bounce). */
  menu: {
    open: { period: 0.94, bounce: 0.18 },
    close: { period: 0.56, bounce: 0.1 },
    reach: { period: 0.43, bounce: 0.47 },
    size: { period: 0.33, bounce: 0 },
    reachAcross: { period: 0.54, bounce: 0.28 },
    sizeAcross: { period: 0.58, bounce: 0.2 },
    /** Corners stay round (a pill) until this far, easing to the menu's own by `roundUntil`. */
    roundFrom: 0.55,
    roundUntil: 0.85,
    /** The control's label goes between these two points of the way. */
    labelFrom: 0.01,
    labelTo: 0.12,
    /** The content shows between these two points, a little larger (`contentZoom`) until `contentZoomFrom`. */
    contentFrom: 0.3,
    contentTo: 0.7,
    contentZoom: 0.22,
    contentZoomFrom: 0.45,
    /** Closing, the content is gone this long (ms) after the close begins. */
    closeFade: 120,
    /** The control's glass turns to the card's over this long (s). */
    frost: 0.28,
  },
  /** With Reduce Motion: a calm fade and a small scale, nothing thrown. */
  calm: { duration: 180, from: 0.96 },
  /**
   * A long list to choose from (time zones, currencies): a sheet of glass rises from the
   * bottom with a search field on top, rather than a list out of the control.
   */
  picker: {
    /** A select with more options than this searches them in a sheet. */
    searchFrom: 12,
    /** The sheet's height, as a share of the screen's. */
    heightShare: 0.82,
    radius: 32,
    /** A row with a leading mark or a second line. */
    rowHeight: 56,
    leadingSize: 28,
    grabber: { width: 36, height: 5 },
    /** Rising, the sheet overshoots a little; going, it falls straight away. */
    open: { omega: 15, zeta: 0.82 },
    close: { omega: 20, zeta: 1 },
    /** Dragged down this far (pt) or flicked this fast (pt/s), the sheet lets go. */
    dismissDrag: 120,
    dismissVelocity: 900,
    /** Dragged up, the sheet gives only this share of the way. */
    overDrag: 0.15,
    /** The page behind dims to this. */
    dim: 1,
    /** With Reduce Motion the sheet fades in and out over this long (ms). */
    fade: 200,
  },
} as const;
