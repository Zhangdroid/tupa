import { Fragment, type PointerEvent, useEffect, useRef, useState } from 'react';

/** Text whose main words stand between asterisks, such as `Your data, *your own roof*`. */
export const Words = ({ of }: { of: string }) =>
  of.split('*').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

/** Moves the light on every main word to the mouse. */
const follow = ({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLElement>) => {
  if (pointerType !== 'mouse') return;
  for (const word of currentTarget.querySelectorAll('strong')) {
    const box = word.getBoundingClientRect();
    word.style.setProperty('--x', `${clientX - box.left}px`);
    word.style.setProperty('--y', `${clientY - box.top}px`);
  }
};

export interface HeadlineProps {
  as?: 'h1' | 'h2' | 'h3';
  size?: 'display' | 'title';
  /** One text, or one for each line. The main words stand between asterisks. */
  of: string | string[];
  /** A faint light on the main words. It passes once and follows the mouse. One on a screen. */
  lit?: boolean;
  className?: string;
}

/** A large line whose main words are heavy and dark, and the rest thin and pale. */
export const Headline = ({
  as: Tag = 'h2',
  size = 'title',
  of,
  lit = false,
  className = '',
}: HeadlineProps) => {
  const ref = useRef<HTMLHeadingElement>(null);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (!lit) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry!.isIntersecting) return;
        setArrived(true);
        seen.disconnect();
      },
      { threshold: 0.6 },
    );
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, [lit]);
  return (
    <Tag
      ref={ref}
      className={`t-${size} ${className}`.trim()}
      data-lit={lit ? (arrived ? 'arrived' : '') : undefined}
      onPointerEnter={lit ? follow : undefined}
      onPointerMove={lit ? follow : undefined}
    >
      {[of].flat().map((line, i) => (
        <Fragment key={line}>
          {i > 0 && ' '}
          {i > 0 && <br />}
          <Words of={line} />
        </Fragment>
      ))}
    </Tag>
  );
};
