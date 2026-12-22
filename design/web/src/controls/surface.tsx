import { type ComponentPropsWithRef, useRef } from 'react';
import { useGlass } from '../hooks';
import { useGrowth } from './growth';

type SurfaceProps = Omit<ComponentPropsWithRef<'div'>, 'ref'> & {
  as?: 'div' | 'section' | 'article';
};

const join = (...names: (string | undefined)[]) => names.filter(Boolean).join(' ');

/** A matte card with a soft shadow. Its height follows its content smoothly. */
export const Card = ({ as: Tag = 'div', className, ...props }: SurfaceProps) => {
  const ref = useRef<HTMLDivElement>(null);
  useGlass(ref, 'panel');
  useGrowth(ref);
  return <Tag ref={ref} {...props} className={join('t-card', className)} data-glass="panel" />;
};

/** A glass strip for a few small controls that sit directly on the page. */
export const Bar = ({ as: Tag = 'div', ...props }: SurfaceProps) => {
  const ref = useRef<HTMLDivElement>(null);
  useGlass(ref, 'bar');
  return <Tag ref={ref} {...props} data-glass="bar" />;
};
