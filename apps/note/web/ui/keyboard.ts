import { useEffect } from 'react';

/** Keeps the bar above the keyboard of a phone, which covers the page instead of making it shorter. */
export function useKeyboardRoom() {
  useEffect(() => {
    const view = visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const place = () => {
      const hidden = view.scale === 1 ? innerHeight - view.height - view.offsetTop : 0;
      root.style.setProperty('--keyboard', `${Math.max(0, Math.round(hidden))}px`);
      root.toggleAttribute('data-keyboard', hidden > 80);
    };
    place();
    view.addEventListener('resize', place);
    view.addEventListener('scroll', place);
    return () => {
      view.removeEventListener('resize', place);
      view.removeEventListener('scroll', place);
      root.style.removeProperty('--keyboard');
      root.removeAttribute('data-keyboard');
    };
  }, []);
}
