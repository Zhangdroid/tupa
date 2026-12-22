import { type ReactNode, useRef } from 'react';
import { calm } from '../engine/motion';
import { useBrowserLayoutEffect } from '../hooks';

const MS = 460;

/** Follows the height of its content smoothly, such as in a card whose steps differ in length. */
export const Grow = ({ children }: { children: ReactNode }) => {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useBrowserLayoutEffect(() => {
    const box = outer.current!;
    let last: number | undefined;
    let running: Animation | undefined;
    const { paddingTop, paddingBottom } = getComputedStyle(box);
    const padding = parseFloat(paddingTop) + parseFloat(paddingBottom);
    // The height stays automatic, so the content is never cut off when nothing moves.
    const follow = () => {
      const from = running?.playState === 'running' ? box.offsetHeight : last;
      const to = inner.current!.offsetHeight + padding;
      if (to === last) return;
      last = to;
      running?.cancel();
      if (from === undefined || Math.abs(from - to) < 1 || calm()) return;
      running = box.animate([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: MS,
        easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)',
      });
    };
    // Runs before the next frame, so the glass never sees the final height too early.
    const changes = new MutationObserver(follow);
    changes.observe(inner.current!, { childList: true, characterData: true, subtree: true });
    // Fonts and the width of the window also change the height.
    const size = new ResizeObserver(follow);
    size.observe(inner.current!);
    return () => {
      changes.disconnect();
      size.disconnect();
      running?.cancel();
    };
  }, []);
  return (
    <div ref={outer} className="t-grow">
      <div ref={inner}>{children}</div>
    </div>
  );
};
