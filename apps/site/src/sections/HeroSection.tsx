import { useEffect, useRef, useState } from 'react';
import { GROUPS, LANGUAGES, SOURCES, useCopy, useLang, type Lang } from '../content';
import { Lines } from './Lines';
import { Hero } from '../scene/hero';
import { clamp, step } from '../scene/math';

type Shown = { group: number } | { asked: number } | null;

export const HeroSection = ({ onLang }: { onLang: (lang: Lang) => void }) => {
  const lang = useLang();
  const { nav, hero: words } = useCopy();
  const canvas = useRef<HTMLCanvasElement>(null);
  const section = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const hero = useRef<Hero | null>(null);
  const turn = useRef(0);
  const [phase, setPhase] = useState<0 | 1>(0);
  const [shown, setShown] = useState<Shown>(null);
  const [lost, setLost] = useState(false);

  const openMemory = (memory: number, index?: number) => {
    const found = GROUPS.findIndex((ids) => ids.includes(memory));
    const group = GROUPS[found]!;
    const others = group.filter((id) => id !== memory);
    const start = Math.max(0, group.indexOf(memory));
    const around = others.map((_, i) => others[(i + start) % others.length]!);
    hero.current?.open([memory, ...around.slice(0, 3)], index);
    setShown({ group: found });
  };
  const close = () => {
    hero.current?.close();
    setShown(null);
  };
  const ask = (i: number) => {
    hero.current?.answer(words.questions[i]!.answer, SOURCES[i]!);
    setShown({ asked: i });
  };

  useEffect(() => {
    let scene: Hero;
    try {
      scene = new Hero(canvas.current!, lang, { onPhase: setPhase });
    } catch {
      setLost(true);
      setPhase(1);
      return;
    }
    hero.current = scene;
    Object.assign(window, { __hero: scene });
    const onScroll = () => {
      const box = section.current!.getBoundingClientRect();
      const p = clamp(-box.top / Math.max(1, box.height - innerHeight));
      scene.setScroll(p);
      pin.current!.style.setProperty('--text', String(1 - step(0.03, 0.24, p)));
      pin.current!.style.setProperty('--day', String(step(0.7, 0.93, p)));
      pin.current!.toggleAttribute('data-gone', p > 0.2);
      if (p > 0.14) setShown((now) => (now ? (scene.close(), null) : now));
    };
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      scene.close();
      setShown(null);
    };
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('scroll', onScroll);
      removeEventListener('keydown', onKey);
      scene.dispose();
    };
  }, []);

  useEffect(() => {
    hero.current?.setLang(lang);
    hero.current?.close();
    setShown(null);
  }, [lang]);

  const asked = shown && 'asked' in shown ? shown.asked : -1;
  const question = words.questions[asked];
  return (
    <header className="hero" ref={section}>
      <div className="pin" ref={pin} data-phase={phase} data-lost={lost || undefined}>
        <canvas
          ref={canvas}
          aria-hidden="true"
          onPointerMove={(e) => hero.current?.movePointer(e.clientX, e.clientY)}
          onPointerLeave={(e) => hero.current?.movePointer(e.clientX, e.clientY, false)}
          onClick={(e) => {
            hero.current?.movePointer(e.clientX, e.clientY);
            const wasOpen = shown !== null;
            if (wasOpen) return close();
            const hit = hero.current?.tap();
            if (hit) openMemory(hit.memory, hit.index);
          }}
        />
        <nav className="top" aria-label={nav.label}>
          <a className="logo" href="#top">
            <img src="./tupa.svg" alt="" width="36" height="36" />
            Tupa
          </a>
          <div>
            <a href="#home">{nav.home}</a>
            <a href="#agents">{nav.agents}</a>
            <a href="#apps">{nav.apps}</a>
            <button
              className="lang"
              lang={lang === 'en' ? 'zh-Hans' : 'en'}
              onClick={() => onLang(lang === 'en' ? 'zh' : 'en')}
            >
              {LANGUAGES[lang === 'en' ? 'zh' : 'en']}
            </button>
            <a className="pill" href="#start">
              {nav.install}
            </a>
          </div>
        </nav>
        <div className="words" id="top">
          <p className="before" aria-hidden={phase === 1}>
            <Lines of={words.before} />
          </p>
          <div className="after">
            <h1>
              <Lines of={words.title} />
            </h1>
            <p>{words.lead}</p>
            <div className="ask" role="group" aria-label={words.ask}>
              {words.questions.map((q, i) => (
                <button
                  key={q.ask}
                  aria-pressed={asked === i}
                  onClick={() => (asked === i ? close() : ask(i))}
                >
                  {q.ask}
                </button>
              ))}
              <button
                className="plain"
                onClick={() => openMemory([0, 6, 12, 10][turn.current++ % 4]!)}
              >
                {words.open}
              </button>
            </div>
          </div>
        </div>
        <div className="caption" aria-live="polite" data-on={shown !== null || undefined}>
          {shown && (
            <>
              <p>
                {question ? (
                  <>
                    <b>{question.answer}</b>
                    <span>{question.from}</span>
                  </>
                ) : (
                  'group' in shown && words.groups[shown.group]
                )}
              </p>
              <button onClick={close} aria-label={words.close}>
                <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>
            </>
          )}
        </div>
        <p className="sample">{words.sample}</p>
        <div className="day" />
      </div>
    </header>
  );
};
