import { type RefObject, useEffect } from 'react';

/** Shows a picture behind the element. It is fetched only when the scroll gets close. */
export const useStill = (ref: RefObject<HTMLElement | null>, url: string) =>
  useEffect(() => {
    const element = ref.current!;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        element.style.backgroundImage = `url("${url}")`;
        watcher.disconnect();
      },
      { rootMargin: '150% 0px' },
    );
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [ref, url]);
