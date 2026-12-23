import { addScene, Bar, Button, Chip, IconButton, setScheme } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { DEMO, pageHref } from '../address';
import { GROUPS, SOURCES, useCopy, useLang } from '../content';
import { Headline } from './Headline';
import { Lines, Words } from './Lines';
import { expose } from '../scene/expose';
import { Hero } from '../scene/hero';
import { leadOn } from '../scene/lead';
import { clamp, step } from '../scene/math';

type Shown = { group: number } | { asked: number } | null;
/** From here on the screen is filled with light, so the page can turn from night to day. */
const DAY = 0.56;
/** Where the scroll is, in screens: the arch builds, stands for a while, then the way in begins. */
const BUILD = [0.06, 0.92] as const;
const ENTER = 1.25;
const INSIDE = 1.4;
/** How far the page scrolls while the picture stays, as in style.css. */
const WAY = 2.65;

export const HeroSection = () => {
  const lang = useLang();
  const { hero: words, demo, nav } = useCopy();
  const section = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const hero = useRef<Hero | null>(null);
  const turn = useRef(0);
  const [phase, setPhase] = useState<0 | 1>(0);
  const [shown, setShown] = useState<Shown>(null);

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
    // Not `innerHeight`: it changes in the middle of a scroll when a phone hides its bars.
    const screenHeight = () => (section.current!.offsetHeight - pin.current!.offsetHeight) / WAY;
    // Halfway between the finished arch and the way in.
    const lead = leadOn(() => ((BUILD[1] + ENTER) / 2) * screenHeight());
    const scene = new Hero(pin.current!, lang, {
      onPhase: setPhase,
      onDrawn: () => document.documentElement.setAttribute('data-drawn', ''),
      onShown: () => lead.start(),
    });
    hero.current = scene;
    const remove = addScene(pin.current!, scene, scene.isLive);
    expose('__hero', scene);
    let night: boolean | undefined;
    const onScroll = () => {
      const screen = screenHeight();
      const screens = Math.max(0, -section.current!.getBoundingClientRect().top / screen);
      const p = clamp((screens - ENTER) / INSIDE);
      scene.setScroll(clamp((screens - BUILD[0]) / (BUILD[1] - BUILD[0])), p);
      const { style } = pin.current!;
      style.setProperty('--gone', `${-Math.max(0, screens - ENTER) * screen}px`);
      style.setProperty('--text', String(1 - step(0.1, 0.34, p)));
      // The next section comes out of the light once it fills the screen.
      document.documentElement.style.setProperty('--rise', String(step(0.57, 0.67, p)));
      pin.current!.toggleAttribute('data-gone', p > 0.6);
      document.documentElement.toggleAttribute('data-inside', screens > ENTER + 0.12);
      if (p > 0.2) setShown((now) => (now ? (scene.close(), null) : now));
      if (night !== p < DAY) {
        night = p < DAY;
        setScheme(night ? 'dark' : 'light');
        // The styles go by this and not by `data-theme`, which a frame around the page may change.
        document.documentElement.toggleAttribute('data-dusk', night);
      }
    };
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll);
    // The next page comes out of this door.
    const onLeave = () => {
      const door = scene.door();
      if (door) sessionStorage.setItem('door', JSON.stringify(door));
    };
    addEventListener('pageswap', onLeave);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      scene.close();
      setShown(null);
    };
    addEventListener('keydown', onKey);
    return () => {
      lead.end();
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onScroll);
      removeEventListener('pageswap', onLeave);
      removeEventListener('keydown', onKey);
      remove();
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
    <header className="hero" ref={section} id="top">
      <div className="pin" ref={pin} data-phase={phase} data-shown={shown ? '' : undefined}>
        <div
          className="view"
          aria-hidden="true"
          onPointerMove={(e) => hero.current?.movePointer(e.clientX, e.clientY)}
          onPointerLeave={(e) => hero.current?.movePointer(e.clientX, e.clientY, false)}
          onClick={(e) => {
            hero.current?.movePointer(e.clientX, e.clientY);
            if (shown !== null) return close();
            const hit = hero.current?.tap();
            if (hit) openMemory(hit.memory, hit.index);
          }}
        />
        {/* Both texts are always here, so they only fade. */}
        <p className="before" inert={phase === 1}>
          <Lines of={words.before} />
        </p>
        <div className="words">
          <div className="after" data-fades inert={phase === 0}>
            <Headline as="h1" of={words.title} shown={phase === 1} />
            <p>
              <Words of={words.lead} />
            </p>
          </div>
          <div className="actions" data-fades inert={phase === 0}>
            {/* These parts go with the scroll, and their glass with them. */}
            <div data-fades>
              <Button variant="primary" href={DEMO}>
                {demo}
              </Button>
              <Button href={pageHref('install')}>{nav.install}</Button>
            </div>
          </div>
          <div className="ask" data-fades inert={phase === 0} role="group" aria-label={words.ask}>
            <div data-fades>
              {words.questions.map((q, i) => (
                <Chip
                  key={q.ask}
                  pressed={asked === i}
                  onPressedChange={(on) => (on ? ask(i) : close())}
                >
                  {q.ask}
                </Chip>
              ))}
              <Button onClick={() => openMemory([0, 6, 12, 10][turn.current++ % 4]!)}>
                {words.open}
              </Button>
            </div>
          </div>
        </div>
        <div className="caption" aria-live="polite">
          {shown && (
            <Bar key={JSON.stringify(shown)}>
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
              <IconButton variant="ghost" icon="close" label={words.close} onClick={close} />
            </Bar>
          )}
        </div>
      </div>
    </header>
  );
};
