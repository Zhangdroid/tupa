import { calm, Dock, Stage } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { COPY, LangContext, type Lang } from './content';
import { Agents } from './sections/Agents';
import { Apps } from './sections/Apps';
import { HeroSection } from './sections/HeroSection';
import { Hosts } from './sections/Hosts';
import { Start } from './sections/Start';

/** English, unless the browser asks for Chinese first. */
const spoken = (): Lang => {
  const known = navigator.languages.map((tag) => tag.slice(0, 2).toLowerCase());
  return known.find((tag) => tag === 'en' || tag === 'zh') === 'zh' ? 'zh' : 'en';
};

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
  const open = (next: Page | 'top') => {
    ignoreUntil.current = performance.now() + 1000;
    setPage(next === 'top' ? undefined : next);
    document.getElementById(next)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
  };
  return [page, open] as const;
};

export const App = () => {
  const [lang, setLang] = useState<Lang>(spoken);
  const [page, open] = usePage();
  const { nav, hero } = COPY[lang];
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  }, [lang]);
  useEffect(() => {
    const onChange = () => setLang(spoken());
    addEventListener('languagechange', onChange);
    return () => removeEventListener('languagechange', onChange);
  }, []);
  const labels = { home: nav.home, agents: nav.agents, apps: nav.apps, start: nav.install };
  return (
    <LangContext value={lang}>
      <Stage
        dock={
          <>
            <Dock
              pages={PAGES.map((value) => ({ value, label: labels[value] }))}
              value={page}
              brand={<span className="berth" />}
              onValueChange={open}
              labels={{ navigation: nav.label, add: '', close: hero.close, undo: '' }}
            />
            {/* It starts in the corner and moves into the navigation when the scroll goes inside. */}
            <button className="logo" type="button" onClick={() => open('top')}>
              <img src="./tupa.svg" alt="" width="40" height="40" />
              <span>Tupa</span>
            </button>
          </>
        }
      >
        <HeroSection onInstall={() => open('start')} />
        <Hosts />
        <Agents />
        <Apps />
        <Start onOpen={open} />
      </Stage>
    </LangContext>
  );
};
