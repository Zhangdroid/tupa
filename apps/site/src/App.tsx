import { useEffect, useState } from 'react';
import { LangContext, type Lang } from './content';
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

export const App = () => {
  const [lang, setLang] = useState<Lang>(chosen);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      /* The choice then lasts for this visit only. */
    }
  }, [lang]);
  return (
    <LangContext value={lang}>
      <HeroSection onLang={setLang} />
      <main>
        <Hosts />
        <Agents />
        <Apps />
        <Start />
      </main>
    </LangContext>
  );
};
