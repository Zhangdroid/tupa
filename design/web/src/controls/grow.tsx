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
    // The height stays automatic, so the content is never cut off when nothing moves.
    const observer = new ResizeObserver(() => {
      const from = running?.playState === 'running' ? box.offsetHeight : last;
      running?.cancel();
      const to = box.offsetHeight;
      last = to;
      if (from === undefined || Math.abs(from - to) < 1 || calm()) return;
      running = box.animate([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: MS,
        easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)',
      });
    });
    observer.observe(inner.current!);
    return () => {
      observer.disconnect();
      running?.cancel();
    };
  }, []);
  return (
    <div ref={outer} className="t-grow">
      <div ref={inner}>{children}</div>
    </div>
  );
};
