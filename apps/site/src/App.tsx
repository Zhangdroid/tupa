import { calm, Dock, Stage } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { COPY, LangContext } from './content';
import { logoHref, pageHref } from './address';
import { useSpoken } from './language';
import { Agents } from './sections/Agents';
import { Apps } from './sections/Apps';
import { Footer } from './sections/Footer';
import { HeroSection } from './sections/HeroSection';
import { Hosts } from './sections/Hosts';
import { Start } from './sections/Start';

const PAGES = ['home', 'agents', 'apps', 'start'] as const;
type Page = (typeof PAGES)[number];

/** The section on the screen. None is chosen on the first screen. */
const usePage = () => {
  const [page, setPage] = useState<Page>();
  const ignoreUntil = useRef(0);
  useEffect(() => {
    const onScroll = () => {
      if (performance.now() < ignoreUntil.current) return;
      const passed = PAGES.filter((id) => {
        const section = document.getElementById(id);
        return section && section.getBoundingClientRect().top < innerHeight * 0.45;
      });
      setPage(passed.at(-1));
    };
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  // The other pages link to a part of this one. It was not there yet when the browser looked for it.
  useEffect(() => {
    const part = PAGES.find((id) => location.hash === `#${id}`);
    if (part) document.getElementById(part)?.scrollIntoView({ behavior: 'instant' });
  }, []);
  const open = (next: Page | 'top') => {
    ignoreUntil.current = performance.now() + 1000;
    setPage(next === 'top' ? undefined : next);
    document.getElementById(next)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
  };
  return [page, open] as const;
};

export const App = () => {
  const lang = useSpoken();
  const [page, open] = usePage();
  const { nav, hero } = COPY[lang];
  const sections = PAGES.map((value) => ({
    value,
    label: { home: nav.home, agents: nav.agents, apps: nav.apps, start: nav.install }[value],
  }));
  return (
    <LangContext value={lang}>
      <Stage
        dock={
          <>
            <Dock
              pages={[...sections, { value: 'docs' as const, label: nav.docs }]}
              value={page}
              brand={<span className="berth" />}
              onValueChange={(next) =>
                next === 'docs' ? location.assign(pageHref(next)) : open(next)
              }
              labels={{ navigation: nav.label, add: '', close: hero.close, undo: '' }}
            />
            {/* It starts in the corner and moves into the navigation when the scroll goes inside. */}
            <button className="logo" type="button" onClick={() => open('top')}>
              <img src={logoHref()} alt="" width="40" height="40" />
              <span>Tupa</span>
            </button>
          </>
        }
      >
        <HeroSection onInstall={() => open('start')} />
        <Hosts />
        <Agents />
        <Apps />
        <Start />
        <Footer onOpen={open} />
      </Stage>
    </LangContext>
  );
};
