import { calm } from '@tupa/controls';
import { createContext, use, useLayoutEffect, useRef } from 'react';

const easing = 'cubic-bezier(0.3, 0.9, 0.25, 1)';
/** What moves further than this many pixels fades in at its new place instead. */
const far = 200;
/** Everything that has a place of its own. A group carries its lines, whose places count from it. */
const parts = 'section, .h-lines, .h-resting, li, h2, .h-week, .h-order, .h-fold, .h-trip';

/** Says that a part of the page opened or closed, so that what lies below glides. */
const Settle = createContext(() => {});
export const SettleProvider = Settle.Provider;
export const useSettle = () => use(Settle);

/**
 * What stays glides to its new place when lines come or go. What is new, or goes to another group,
 * fades in once there is room for it, so no words run across others. Call it in the component that
 * draws the page: it looks after every time that this one is drawn.
 */
export function useGlide() {
  const root = useRef<HTMLDivElement>(null);
  const places = useRef<Map<string, { x: number; y: number }>>(undefined);
  useLayoutEffect(() => {
    // With nothing to do there are no lines.
    if (!root.current) {
      places.current = undefined;
      return;
    }
    const before = places.current;
    const next = new Map<string, { x: number; y: number }>();
    const page = root.current.closest('.a-home');
    for (const one of [
      ...root.current.querySelectorAll<HTMLElement>(parts),
      ...(page?.querySelectorAll<HTMLElement>('footer') ?? []),
    ]) {
      const group = one.closest<HTMLElement>('[data-group]')?.dataset.group ?? '';
      const key = `${group} ${one.dataset.line ?? `${one.tagName} ${one.className} ${one.dataset.glide ?? ''}`}`;
      // Its place without the motion that it may still be in.
      const to = { x: one.offsetLeft, y: one.offsetTop };
      next.set(key, to);
      if (!before || calm()) continue;
      const from = before.get(key);
      // Over a long way it would cross half the page, and glass is slower than the words on it.
      if (!from || Math.abs(from.y - to.y) > far) {
        // The lines of a new group fade in by themselves.
        if (one.matches('section, .h-lines')) continue;
        one.animate([{ opacity: 0 }, { opacity: 1 }], {
          ...{ duration: 260, delay: 340, fill: 'backwards', easing: 'ease-out' },
        });
      } else if (from.x !== to.x || from.y !== to.y)
        one.animate(
          [
            { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` },
            { transform: 'none' },
          ],
          { duration: 380, easing },
        );
    }
    places.current = next;
  });
  return root;
}
