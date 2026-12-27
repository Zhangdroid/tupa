/**
 * What moves on the page. `document.getAnimations()` and `getAnimations({ subtree: true })` would say it
 * at once, but Safari puts all of them in order for that and can crash on the way, which closes the whole
 * page (seen in iOS 27.2). So this asks each element for its own only, and there is nothing to order.
 */
export const animationsIn = (root: Element) =>
  [root, ...root.querySelectorAll('*')].flatMap((element) => element.getAnimations());

const isOver = ({ playState, effect }: Animation) =>
  playState === 'finished' ||
  playState === 'idle' ||
  effect?.getComputedTiming().endTime === Infinity;

/** The elements where something started that is not over yet. */
const started = new Set<Element>();

/** Whether one of the animations under way is like this. */
export const isAnyMoving = (counts: (animation: Animation) => boolean) => {
  let found = false;
  for (const element of started) {
    const own = element.isConnected ? element.getAnimations() : [];
    if (own.every(isOver)) started.delete(element);
    else found ||= own.some(counts);
  }
  return found;
};

/** Notes from now on where something starts to move. `onStart` hears of animations in the styles. */
export const followMotion = (signal: AbortSignal, onStart: (element: Element) => void) => {
  for (const element of document.querySelectorAll('*'))
    if (element.getAnimations().length) started.add(element);
  const note = ({ type, target }: Event) => {
    if (!(target instanceof Element)) return;
    started.add(target);
    // One with a delay starts long after the change that brought it.
    if (type === 'animationstart') onStart(target);
  };
  for (const type of ['transitionrun', 'animationstart'])
    document.addEventListener(type, note, { capture: true, signal });
  // What a script starts has no event.
  const { animate } = Element.prototype;
  Element.prototype.animate = function (...how) {
    started.add(this);
    return animate.apply(this, how);
  };
  signal.addEventListener('abort', () => {
    Element.prototype.animate = animate;
    started.clear();
  });
};
