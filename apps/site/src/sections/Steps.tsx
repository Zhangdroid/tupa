import { Niche, Trail } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { onArrival } from '../scene/film';

const STEPS = ['letter', 'talk', 'arch', 'key'] as const;

/** How long the light stays on a step while it shows the way, in milliseconds. */
const STAY = 780;

/** What happens after the letter. A light walks along the way once. */
export const Steps = ({ of }: { of: { title: string; text: string }[] }) => {
  const list = useRef<HTMLOListElement>(null);
  const walk = useRef(0);
  const [at, setAt] = useState(-1);
  // Shows the way once, then rests where you begin.
  useEffect(() => {
    const show = () => {
      setAt(0);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      // One step after another, a longer look at the last one, and back.
      const way = [...of.keys()].slice(1).concat(of.length - 1, 0);
      walk.current = window.setInterval(() => {
        setAt(way.shift()!);
        if (!way.length) clearInterval(walk.current);
      }, STAY);
    };
    const stop = onArrival(list.current!, () => {}, show);
    return () => {
      stop();
      clearInterval(walk.current);
    };
  }, [of.length]);
  const go = (step: number) => {
    clearInterval(walk.current);
    setAt(step);
  };
  return (
    <Trail className="steps" ref={list} onPointerLeave={() => go(0)}>
      {of.map(({ title, text }, i) => (
        <li
          key={title}
          data-icon={STEPS[i]}
          data-passed={i < at ? '' : undefined}
          onPointerEnter={() => go(i)}
        >
          <Niche icon={STEPS[i]!} lit={i === at} />
          <h3 className="t-heading">{title}</h3>
          <p>{text}</p>
        </li>
      ))}
    </Trail>
  );
};
