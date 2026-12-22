import { calm } from '@tupa/controls';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { Lines } from './Lines';

/** Moves the light on every main word to the pointer. */
const follow = ({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLElement>) => {
  if (pointerType !== 'mouse') return;
  for (const word of currentTarget.querySelectorAll('strong')) {
    const box = word.getBoundingClientRect();
    word.style.setProperty('--x', `${clientX - box.left}px`);
    word.style.setProperty('--y', `${clientY - box.top}px`);
  }
};

/**
 * The one large line of a section. A faint light passes over its main words once, when it arrives,
 * and follows the mouse. `shown` says when, where the scroll cannot tell.
 */
export const Headline = ({
  as: Tag = 'h2',
  of,
  shown,
}: {
  as?: 'h1' | 'h2';
  of: string[];
  shown?: boolean;
}) => {
  const line = useRef<HTMLHeadingElement>(null);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (shown !== undefined || calm()) return;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setArrived(true);
        watcher.disconnect();
      },
      { rootMargin: '0px 0px -22%', threshold: 0.9 },
    );
    watcher.observe(line.current!);
    return () => watcher.disconnect();
  }, [shown]);
  return (
    <Tag
      ref={line}
      className={`${Tag === 'h1' ? 't-display' : 't-title'} glow`}
      data-arrived={(shown ?? arrived) || undefined}
      onPointerEnter={follow}
      onPointerMove={follow}
    >
      <Lines of={of} />
    </Tag>
  );
};
