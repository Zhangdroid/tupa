import { changePage } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

const depth = (path: string) => path.split('/').filter(Boolean).length;
const direction = (from: string, to: string) =>
  depth(to) > depth(from) ? 'forward' : depth(to) < depth(from) ? 'back' : 'none';
const here = () => location.pathname.replace(/(.)\/$/, '$1');

/** Links are plain links. This one follows them without loading the page again. */
export const go = (href: string) => {
  history.pushState(null, '', href);
  dispatchEvent(new Event('go'));
};

export const usePath = () => {
  const [path, setPath] = useState(here);
  useEffect(() => {
    let shown = here();
    const show = (scroll: boolean) => {
      const next = here();
      if (next === shown) return;
      const way = direction(shown, next);
      shown = next;
      changePage(() => {
        flushSync(() => setPath(next));
        if (scroll) scrollTo({ top: 0, behavior: 'instant' });
      }, way);
    };
    const onGo = () => show(true);
    const onBack = () => show(false);
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest('a');
      if (
        !link ||
        event.defaultPrevented ||
        event.button ||
        link.target ||
        link.hasAttribute('download')
      )
        return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      // Files, such as a picture in full size, have an ending.
      if (link.origin !== location.origin || /\.\w+$/.test(link.pathname)) return;
      if (link.pathname === location.pathname) return;
      event.preventDefault();
      go(link.href);
    };
    addEventListener('go', onGo);
    addEventListener('popstate', onBack);
    document.addEventListener('click', onClick);
    return () => {
      removeEventListener('go', onGo);
      removeEventListener('popstate', onBack);
      document.removeEventListener('click', onClick);
    };
  }, []);
  return path;
};
