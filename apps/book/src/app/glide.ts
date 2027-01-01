import { useLayoutEffect, useRef } from 'react';

/** What stays in a list glides to its new place when others come or go. */
export function useGlide<T extends HTMLElement>() {
  const list = useRef<T>(null);
  const known = useRef({ width: 0, places: new Map<Element, { x: number; y: number }>() });
  // After each render, because any of them may bring another order.
  useLayoutEffect(() => {
    const { width, places } = known.current;
    const now = list.current!.clientWidth;
    const next = new Map<Element, { x: number; y: number }>();
    for (const item of list.current!.children as HTMLCollectionOf<HTMLElement>) {
      const place = { x: item.offsetLeft, y: item.offsetTop };
      next.set(item, place);
      const from = places.get(item);
      // In a window of another width everything has another place already.
      if (!from || width !== now || (from.x === place.x && from.y === place.y)) continue;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
      item.animate(
        { transform: [`translate(${from.x - place.x}px, ${from.y - place.y}px)`, 'none'] },
        { duration: 380, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
    known.current = { width: now, places: next };
  });
  return list;
}
