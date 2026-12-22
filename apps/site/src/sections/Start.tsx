import { addScene, AsyncButton, Ground, Icon, Niche, type Scene, Trail } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { useCopy } from '../content';
import still from '../models/letter.webp';
import { expose } from '../scene/expose';
import { onArrival } from '../scene/film';
import { HostStage } from '../scene/host-stage';
import { Lines, Words } from './Lines';
import { useStill } from './useStill';

const STEPS = ['letter', 'talk', 'arch', 'key'] as const;
const LETTER = 5;

/** The widest corner of the footer, in pixels. */
const CORNER = 56;
/** The color of the footer in the canvas too, so the shadow of the navigation falls on it. */
const FLOOR: Scene = {
  start: () => {},
  draw: (gl, { framebuffer, viewport: [x, y, width, height], ratio }) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.enable(gl.SCISSOR_TEST);
    gl.clearColor(13 / 255, 29 / 255, 25 / 255, 1);
    // A cross, which leaves out the round corners.
    const corner = Math.round(CORNER * ratio);
    gl.scissor(x, y + corner, width, Math.max(0, height - corner * 2));
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.scissor(x + corner, y, Math.max(0, width - corner * 2), height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
  },
};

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

export const Start = ({
  onOpen,
}: {
  onOpen: (page: 'top' | 'home' | 'agents' | 'apps' | 'start') => void;
}) => {
  const { nav, start, footer } = useCopy();
  const ground = useRef<HTMLElement>(null);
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
  useEffect(() => addScene(ground.current!, FLOOR, () => false), []);
  const pages = ['home', 'agents', 'apps'] as const;
  return (
    <>
      <section className="wide" id="start">
        <div className="start">
          <div>
            <h2 className="t-title">
              <Lines of={start.title} />
            </h2>
            <p className="t-lead">
              <Words of={start.lead} />
            </p>
            <article className="letter">
              <header>
                <span>{start.to}</span>
                <img src="./tupa.svg" alt="" width="46" height="46" />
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
      <footer ref={ground}>
        <div className="wide">
          <div className="foot">
            <p className="line">
              <Lines of={footer.line} />
            </p>
            <nav aria-label={footer.explore}>
              <h3>{footer.explore}</h3>
              {pages.map((page) => (
                <button key={page} type="button" onClick={() => onOpen(page)}>
                  {nav[page]}
                </button>
              ))}
              <button type="button" onClick={() => onOpen('start')}>
                {nav.install}
              </button>
            </nav>
            <nav aria-label={footer.more}>
              <h3>{footer.more}</h3>
              <a href="https://tupa.one/docs">{footer.guide}</a>
              <a href="https://tupa.one/support">{footer.support}</a>
              <a href="https://tupa.one/privacy">{footer.privacy}</a>
              <a href="https://tupa.one/terms">{footer.terms}</a>
            </nav>
          </div>
          <div className="base">
            <p>{footer.source}</p>
            <button type="button" onClick={() => onOpen('top')}>
              {footer.top}
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        <div className="sign">
          {/* The button above says the same, so this one is only for the pointer. */}
          <button
            type="button"
            className="door"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => onOpen('top')}
          />
          <Ground light="50%" stones />
        </div>
      </footer>
    </>
  );
};
