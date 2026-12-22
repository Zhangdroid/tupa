import { type ReactNode, useRef } from 'react';
import { useGrowth } from './growth';

/**
 * Follows the height of its content smoothly. Cards and sheets do this by themselves, so it is only
 * for a part of a page without a card.
 */
export const Grow = ({ children }: { children: ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  useGrowth(ref);
  return (
    <div ref={ref} className="t-grow">
      <div>{children}</div>
    </div>
  );
};
