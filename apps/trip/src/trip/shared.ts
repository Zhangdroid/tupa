import { useCallback, useRef } from 'react';

/** The trip whose poster grows into its page, and shrinks back into its poster on return. */
let travelling: string | undefined;

/**
 * Only one poster may carry the name at a time, so it gets it when it is opened. The page of a trip
 * names its photo the same, see `styles.css`.
 */
export function useShared(id: string) {
  const element = useRef<HTMLElement>(null);
  const ref = useCallback(
    (node: HTMLElement | null) => {
      element.current = node;
      if (node && travelling === id) node.style.viewTransitionName = 'trip-photo';
    },
    [id],
  );
  const onOpen = useCallback(() => {
    travelling = id;
    document.querySelectorAll<HTMLElement>('.poster').forEach((poster) => {
      poster.style.viewTransitionName = poster === element.current ? 'trip-photo' : '';
    });
  }, [id]);
  return { ref, onOpen };
}
