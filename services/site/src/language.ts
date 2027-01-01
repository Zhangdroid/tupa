import { useEffect, useLayoutEffect, useState } from 'react';
import type { Lang } from './content';

/** English, unless the browser asks for Chinese first. */
export const spoken = (): Lang => {
  const known = navigator.languages.map((tag) => tag.slice(0, 2).toLowerCase());
  return known.find((tag) => tag === 'en' || tag === 'zh') === 'zh' ? 'zh' : 'en';
};

/** The language of the page. It follows the browser, also when that changes. */
export const useSpoken = (first: () => Lang = spoken) => {
  const [lang, setLang] = useState<Lang>(first);
  // The first picture has to be the one in the file. The language of the person follows at once.
  useLayoutEffect(() => setLang(spoken()), []);
  useEffect(() => {
    if (lang !== spoken()) return;
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  }, [lang]);
  useEffect(() => {
    const onChange = () => setLang(spoken());
    addEventListener('languagechange', onChange);
    return () => removeEventListener('languagechange', onChange);
  }, []);
  return lang;
};
