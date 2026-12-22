import { type ReactNode, useState } from 'react';
import { flushSync } from 'react-dom';
import { changePage } from '../engine/pages';
import { useBrowserLayoutEffect } from '../hooks';

export interface PageSwitchProps {
  /** Names the page. A new name changes pages. `null` keeps the last page until the next is known. */
  id: string | null;
  children: ReactNode;
}

/** Changes pages that follow from state and not from the address, such as after signing in. */
export const PageSwitch = ({ id, children }: PageSwitchProps) => {
  const [shown, setShown] = useState({ id, children });
  // Keeps the latest content of the page, to show while the next one is not known.
  if (id === shown.id && children !== shown.children) setShown({ id, children });
  useBrowserLayoutEffect(() => {
    if (id !== null && id !== shown.id)
      changePage(() => flushSync(() => setShown({ id, children })));
    // Only a new name changes the page. Newer content of it follows with the next render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return id === shown.id ? children : shown.children;
};
