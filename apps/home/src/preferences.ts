import { useSyncExternalStore } from 'react';

// Every Tupa app on a server shares this key, so one choice applies to all of them.
const languageKey = 'tupa.language';
export type Language = 'en' | 'zh-Hans';

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const listeners = new Set<() => void>();
const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing can refuse storage. The page then keeps following the browser.
  }
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    removeEventListener('storage', listener);
  };
};

/** English unless the person chose Chinese or their browser asks for it. */
const language = (): Language => {
  const saved = read(languageKey);
  if (saved === 'en' || saved === 'zh-Hans') return saved;
  return /^zh\b/i.test(navigator.language) ? 'zh-Hans' : 'en';
};
export const useLanguage = () => useSyncExternalStore(subscribe, language, () => 'en' as const);
/** The saved choice, or `system` to follow the browser. */
export type LanguageChoice = Language | 'system';
const choice = (): LanguageChoice => {
  const saved = read(languageKey);
  return saved === 'en' || saved === 'zh-Hans' ? saved : 'system';
};
export const useLanguageChoice = () =>
  [useSyncExternalStore(subscribe, choice, () => 'system' as const), chooseLanguage] as const;
const chooseLanguage = (value: LanguageChoice) => save(languageKey, value);
