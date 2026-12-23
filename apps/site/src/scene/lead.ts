import { calm } from '@tupa/controls';

/** How long someone has to read the first words before the page goes on by itself. */
const READ = 2500;
/** How long the way takes, slow enough to watch the arch build itself. */
const TAKES = 3400;
const DOES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
const gentle = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);

/** Only someone who arrives at the top for the first time may not know that the page goes on. */
const isNew = () => {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return (
    scrollY < 2 &&
    !location.hash &&
    entry?.type === 'navigate' &&
    !document.referrer.startsWith(`${location.origin}/`)
  );
};

/**
 * Scrolls once to the second screen when nobody does anything. Whatever someone does ends it for
 * good, also on the way and before `start`, and a moving mouse puts it off.
 */
export const leadOn = (to: () => number) => {
  if (calm() || !isNew()) return { start() {}, end() {} };
  let isShown = false;
  let timer = 0;
  let frame = 0;
  let isOver = false;
  const end = () => {
    isOver = true;
    isShown = false;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    for (const name of DOES) removeEventListener(name, end);
    removeEventListener('scroll', onScroll);
    removeEventListener('pagehide', end);
    removeEventListener('pointermove', wait);
    document.removeEventListener('visibilitychange', onSeen);
  };
  const go = () => {
    // Off by now if something else moved the page or it lies in the background.
    if (scrollY > 2 || document.hidden) return end();
    removeEventListener('scroll', onScroll);
    removeEventListener('pointermove', wait);
    const goal = to();
    let start = 0;
    let last = scrollY;
    const step = (now: number) => {
      start ||= now;
      // A scrollbar or an assistive tool moved it. A browser may round, but not by this much.
      if (document.hidden || Math.abs(scrollY - last) > 4) return end();
      const part = Math.min(1, (now - start) / TAKES);
      last = goal * gentle(part);
      scrollTo({ top: last, behavior: 'instant' });
      if (part < 1) frame = requestAnimationFrame(step);
      else end();
    };
    frame = requestAnimationFrame(step);
  };
  /** Starts to count, or starts again. */
  const wait = () => {
    clearTimeout(timer);
    if (isShown && !document.hidden) timer = window.setTimeout(go, READ);
  };
  const onScroll = () => {
    if (scrollY > 2) end();
  };
  const onSeen = () => (frame ? end() : wait());
  for (const name of DOES) addEventListener(name, end, { passive: true });
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('pagehide', end);
  addEventListener('pointermove', wait, { passive: true });
  document.addEventListener('visibilitychange', onSeen);
  return {
    /** The first screen is all there. */
    start() {
      isShown = !isOver;
      wait();
    },
    end,
  };
};
