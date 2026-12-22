import { useEffect, useState } from 'react';
import type { Lang } from './content';

/** English, unless the browser asks for Chinese first. */
export const spoken = (): Lang => {
  const known = navigator.languages.map((tag) => tag.slice(0, 2).toLowerCase());
  return known.find((tag) => tag === 'en' || tag === 'zh') === 'zh' ? 'zh' : 'en';
};

/** The language of the page. It follows the browser, also when that changes. */
export const useSpoken = (first: () => Lang = spoken) => {
  const [lang, setLang] = useState<Lang>(first);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  }, [lang]);
  useEffect(() => {
    const onChange = () => setLang(spoken());
    addEventListener('languagechange', onChange);
    return () => removeEventListener('languagechange', onChange);
  }, []);
  return lang;
};
