import { AsyncButton, Niche, Trail } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { docHref, logoHref } from '../address';
import { useCopy } from '../content';
import still from '../models/letter.webp';
import { expose } from '../scene/expose';
import { onArrival } from '../scene/film';
import { HostStage } from '../scene/host-stage';
import { Headline } from './Headline';
import { Words } from './Lines';
import { useStill } from './useStill';

const STEPS = ['letter', 'talk', 'arch', 'key'] as const;
const LETTER = 5;

/** How long the light stays on a step while it shows the way, in milliseconds. */
const STAY = 780;

const Steps = ({ of }: { of: { title: string; text: string }[] }) => {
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

export const Start = () => {
  const { start } = useCopy();
  const prompt = useRef<HTMLParagraphElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HostStage | null>(null);
  useStill(canvas, still);
  useEffect(() => {
    try {
      stage.current = new HostStage(canvas.current!, LETTER, -0.3);
      expose('__letter', stage.current);
    } catch {
      return;
    }
    return () => stage.current?.dispose();
  }, []);
  return (
    <section className="wide" id="start">
      <div className="start">
        <div>
          <Headline of={start.title} />
          <p className="t-lead">
            <Words of={start.lead} />
          </p>
          <article className="letter">
            <header>
              <span>{start.to}</span>
              <img src={logoHref()} alt="" width="46" height="46" />
            </header>
            <p ref={prompt}>{start.prompt}</p>
            <AsyncButton
              variant="primary"
              busy={start.copy}
              done={start.copied}
              action={() => navigator.clipboard.writeText(start.prompt)}
              onError={() => getSelection()?.selectAllChildren(prompt.current!)}
            >
              {start.copy}
            </AsyncButton>
          </article>
          <p className="self">
            <a href={docHref('install')}>{start.self}</a>
          </p>
        </div>
        <canvas
          ref={canvas}
          role="img"
          aria-label={start.picture}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            stage.current?.lean(((e.clientX - box.left) / box.width) * 2 - 1);
          }}
          onPointerLeave={() => stage.current?.lean(0)}
        />
      </div>
      <Steps of={start.steps} />
    </section>
  );
};
