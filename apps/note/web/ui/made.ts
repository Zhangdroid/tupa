import { calm } from '@tupa/controls';
import { useEffect, useSyncExternalStore } from 'react';

let made: string | undefined;
const listeners = new Set<() => void>();
/** A note was begun. The wall brings it into sight the next time someone sees it. */
export function setMade(id: string | undefined) {
  made = id;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The bar and the plus at the bottom lie over the wall. */
const dock = 120;

/** Notes with a star stand first, so on a phone a new one would be below the edge, as if it were lost. */
export function useShowMade(content: unknown) {
  const id = useSyncExternalStore(subscribe, () => made);
  useEffect(() => {
    if (!id) return;
    // The page first goes back to where it was.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const tile = document.querySelector(`[data-note="${CSS.escape(id)}"]`);
        if (!tile) return;
        setMade(undefined);
        const below = tile.getBoundingClientRect().bottom - (innerHeight - dock);
        if (below > 0) scrollBy({ top: below, behavior: calm() ? 'instant' : 'smooth' });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [id, content]);
}
