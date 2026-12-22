import { addScene, AsyncButton, type Scene } from '@tupa/controls';
import { useEffect, useRef } from 'react';
import { LANGUAGES, type Lang, useCopy, useLang } from '../content';
import { Picture } from '../icons';
import { HostStage } from '../scene/host-stage';
import { Lines } from './Lines';

const STEPS = ['envelope-open', 'chats-circle', 'hammer', 'key'];
const LETTER = 5;

/** The widest corner of the footer, in pixels. */
const CORNER = 56;
/** The color of the footer in the canvas too, so the shadow of the navigation falls on it. */
const GROUND: Scene = {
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

export const Start = ({
  onLang,
  onOpen,
}: {
  onLang: (lang: Lang) => void;
  onOpen: (page: 'top' | 'home' | 'agents' | 'apps' | 'start') => void;
}) => {
  const { nav, start, footer } = useCopy();
  const lang = useLang();
  const ground = useRef<HTMLElement>(null);
  const prompt = useRef<HTMLParagraphElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HostStage | null>(null);
  useEffect(() => {
    try {
      stage.current = new HostStage(canvas.current!, LETTER, -0.3);
      Object.assign(window, { __letter: stage.current });
    } catch {
      return;
    }
    return () => stage.current?.dispose();
  }, []);
  useEffect(() => addScene(ground.current!, GROUND, () => false), []);
  const pages = ['home', 'agents', 'apps'] as const;
  return (
    <>
      <section className="wide" id="start">
        <div className="start">
          <div>
            <h2>
              <Lines of={start.title} />
            </h2>
            <p className="lead">{start.lead}</p>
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
        <ol className="steps">
          {start.steps.map(({ title, text }, i) => (
            <li key={title}>
              <Picture name={STEPS[i]!} />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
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
              <a href="https://tupa.one/privacy">{footer.privacy}</a>
              {(Object.keys(LANGUAGES) as Lang[])
                .filter((other) => other !== lang)
                .map((other) => (
                  <button
                    key={other}
                    type="button"
                    lang={other === 'zh' ? 'zh-Hans' : 'en'}
                    onClick={() => onLang(other)}
                  >
                    {LANGUAGES[other]}
                  </button>
                ))}
            </nav>
          </div>
          <div className="base">
            <p>{footer.source}</p>
            <button type="button" onClick={() => onOpen('top')}>
              {footer.top}
              <Picture name="arrow-up" />
            </button>
          </div>
        </div>
        <p className="sign" aria-hidden="true">
          Tupa
        </p>
      </footer>
    </>
  );
};
