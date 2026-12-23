import { calm, Stage } from '@tupa/controls';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LangContext } from './content';
import { useSpoken } from './language';
import { Agents } from './sections/Agents';
import { Apps } from './sections/Apps';
import { Footer } from './sections/Footer';
import { HeroSection } from './sections/HeroSection';
import { Hosts } from './sections/Hosts';
import { type HomePlace, Nav } from './sections/Nav';
import { Start } from './sections/Start';

const PARTS = ['top', 'home', 'agents', 'apps', 'start'] as const;
export type Part = (typeof PARTS)[number];

/** The part on the screen. */
const usePart = () => {
  const [part, setPart] = useState<Part>('top');
  const ignoreUntil = useRef(0);
  useEffect(() => {
    const onScroll = () => {
      if (performance.now() < ignoreUntil.current) return;
      const passed = PARTS.filter((id) => {
        const section = document.getElementById(id);
        return section && section.getBoundingClientRect().top < innerHeight * 0.45;
      });
      setPart(passed.at(-1) ?? 'top');
    };
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  // Someone who comes to a part of this page, or back to where they were, is there from the first
  // frame. The first screen would otherwise turn everything dark for a moment.
  useLayoutEffect(() => {
    const { documentElement: html } = document;
    const { below } = html.dataset;
    if (below === undefined) return;
    if (below) scrollTo({ top: Number(below), behavior: 'instant' });
    else {
      const wanted = PARTS.find((id) => location.hash === `#${id}`);
      if (wanted) setPart(wanted);
      document.getElementById(wanted ?? '')?.scrollIntoView({ behavior: 'instant' });
    }
    // The first picture is far above, so there is nothing to wait for.
    html.setAttribute('data-drawn', '');
    delete html.dataset['below'];
  }, []);
  const open = (next: Part) => {
    ignoreUntil.current = performance.now() + 1000;
    setPart(next);
    document.getElementById(next)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
  };
  return [part, open] as const;
};

const PLACE: Record<Part, HomePlace> = {
  top: 'product',
  home: 'product',
  agents: 'product',
  apps: 'product',
  start: 'start',
};

export const App = () => {
  const lang = useSpoken();
  const [part, open] = usePart();
  return (
    <LangContext value={lang}>
      <Stage
        dock={
          <Nav value={PLACE[part]} onOpen={(place) => open(place === 'product' ? 'top' : place)} />
        }
      >
        <HeroSection onOpen={open} />
        <Hosts />
        <Agents />
        <Apps />
        <Start />
        <Footer onOpen={open} />
      </Stage>
    </LangContext>
  );
};
