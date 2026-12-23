/** How far above the window a picture is drawn, in pixels. A fast scroll back brings it into view. */
const ABOVE = 100;
/** Longer than any page. */
const FAR = 100_000;

/** Whether an element keeps its place in the window while the page scrolls. */
export const standsStill = (element: Element) => {
  for (let at: Element | null = element; at; at = at.parentElement)
    if (/sticky|fixed/.test(getComputedStyle(at).position)) return true;
  return false;
};

/**
 * Holds a canvas that covers the window. The browser scrolls the page at once, and a frame drawn for it
 * comes later, so the browser also moves this canvas along. Each frame puts it back over the window.
 */
export class Pace {
  readonly element = document.createElement('div');
  private motion: Animation | undefined;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.element.style.cssText = `position:fixed;inset:-${ABOVE}px 0 0;pointer-events:none`;
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    this.element.append(canvas);
  }

  /** Call it before each frame. `still` is for a picture that does not scroll with the page. */
  hold(still: boolean) {
    // Firefox has none yet. There the picture waits for the next frame.
    if (still || !('ScrollTimeline' in window)) {
      this.motion?.cancel();
      this.motion = undefined;
      this.canvas.style.transform = '';
      return;
    }
    this.motion ??= this.element.animate(
      { transform: ['translateY(0)', `translateY(${-FAR}px)`] },
      {
        fill: 'both',
        timeline: new ScrollTimeline({ source: document.documentElement }),
        rangeStart: '0px',
        rangeEnd: `${FAR}px`,
      },
    );
    this.canvas.style.transform = `translateY(${scrollY}px)`;
  }
}
