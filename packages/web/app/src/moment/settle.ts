import { calm } from '@tupa/controls';
import { type RefObject, useLayoutEffect } from 'react';

/** Where a part stands inside the root, without the motion that it may still be in. */
const placeOf = (part: HTMLElement, root: HTMLElement) => {
  let [x, y] = [0, 0];
  for (
    let one: HTMLElement | null = part;
    one && one !== root && root.contains(one);
    one = one.offsetParent as HTMLElement | null
  ) {
    x += one.offsetLeft;
    y += one.offsetTop;
  }
  return { x, y };
};

/**
 * What stays on a page glides to its new place when something beside it comes or goes. `parts` names
 * what has a place of its own, and a part inside another one moves only as far as that one does not.
 * The root needs a `position`, since the places are counted from it. Pass what says that the root is
 * there, if it comes later than its component.
 */
export function useSettling(
  root: RefObject<HTMLElement | null>,
  parts: string,
  isThere: unknown = true,
) {
  useLayoutEffect(() => {
    const page = root.current;
    if (!page) return;
    const measure = () =>
      new Map(
        [...page.querySelectorAll<HTMLElement>(parts)].map((one) => [one, placeOf(one, page)]),
      );
    let places = measure();
    // It answers before the browser draws the change.
    const changes = new MutationObserver(() => {
      const before = places;
      places = measure();
      if (calm()) return;
      const ways = new Map<Element, { x: number; y: number }>();
      for (const [one, to] of places) {
        const from = before.get(one);
        const way = from ? { x: from.x - to.x, y: from.y - to.y } : { x: 0, y: 0 };
        ways.set(one, way);
        if (!from) continue;
        const around = one.parentElement?.closest(parts);
        const carried = (around && ways.get(around)) || { x: 0, y: 0 };
        const [x, y] = [way.x - carried.x, way.y - carried.y];
        if (Math.abs(x) < 1 && Math.abs(y) < 1) continue;
        one.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
          ...{ duration: 380, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' },
        });
      }
    });
    changes.observe(page, { childList: true, subtree: true });
    // A window of another size, or a part that grows by itself, is no change of what stands there.
    const sizes = new ResizeObserver(() => {
      places = measure();
    });
    sizes.observe(page);
    return () => {
      changes.disconnect();
      sizes.disconnect();
    };
  }, [root, parts, isThere]);
}
