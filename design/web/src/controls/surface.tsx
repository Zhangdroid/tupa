import { type ComponentPropsWithRef, useRef } from 'react';
import { useGlass } from '../hooks';

type SurfaceProps = Omit<ComponentPropsWithRef<'div'>, 'ref'> & {
  as?: 'div' | 'section' | 'article';
};

const join = (...names: (string | undefined)[]) => names.filter(Boolean).join(' ');

/** A matte card with a soft shadow. */
export const Card = ({ as: Tag = 'div', className, ...props }: SurfaceProps) => {
  const ref = useRef<HTMLDivElement>(null);
  useGlass(ref, 'panel');
  return <Tag ref={ref} {...props} className={join('t-card', className)} data-glass="panel" />;
};

/** A glass strip for a few small controls that sit directly on the backdrop. */
export const Bar = ({ as: Tag = 'div', ...props }: SurfaceProps) => {
  const ref = useRef<HTMLDivElement>(null);
  useGlass(ref, 'bar');
  return <Tag ref={ref} {...props} data-glass="bar" />;
};
