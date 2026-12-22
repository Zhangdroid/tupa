import { calm, Dock, Stage } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { COPY, LangContext, type Lang } from './content';
import { Agents } from './sections/Agents';
import { Apps } from './sections/Apps';
import { HeroSection } from './sections/HeroSection';
import { Hosts } from './sections/Hosts';
import { Start } from './sections/Start';

const KEY = 'tupa-language';
/** English, unless this visitor has chosen another language here before. */
const chosen = (): Lang => {
  try {
    return localStorage.getItem(KEY) === 'zh' ? 'zh' : 'en';
  } catch {
    return 'en';
  }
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
  const open = (next: Page) => {
    ignoreUntil.current = performance.now() + 1000;
    setPage(next);
    document.getElementById(next)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
  };
  return [page, open] as const;
};

export const App = () => {
  const [lang, setLang] = useState<Lang>(chosen);
  const [page, open] = usePage();
  const { nav, hero } = COPY[lang];
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      /* The choice then lasts for this visit only. */
    }
  }, [lang]);
  const labels = { home: nav.home, agents: nav.agents, apps: nav.apps, start: nav.install };
  return (
    <LangContext value={lang}>
      <Stage
        backdrop="sand"
        dock={
          <Dock
            pages={PAGES.map((value) => ({ value, label: labels[value] }))}
            value={page}
            onValueChange={open}
            labels={{ navigation: nav.label, add: '', close: hero.close, undo: '' }}
          />
        }
      >
        <HeroSection onLang={setLang} onInstall={() => open('start')} />
        <Hosts />
        <Agents />
        <Apps />
        <Start onLang={setLang} />
      </Stage>
    </LangContext>
  );
};
