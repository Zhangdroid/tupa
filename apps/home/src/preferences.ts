import { type Language, matchLanguage } from '@tupa/account/languages';
import { usePreferences } from '@tupa/account/react';
import { useEffect, useSyncExternalStore } from 'react';
import { hasTexts, loadTexts, onTexts } from './texts';

const subscribe = (listener: () => void) => {
  addEventListener('languagechange', listener);
  return () => removeEventListener('languagechange', listener);
};
let shown: Language | undefined;

/** The language to show, or nothing while the first one is on its way. */
export const useReadyLanguage = (): Language | undefined => {
  const { language } = usePreferences();
  const own = useSyncExternalStore(
    subscribe,
    () => matchLanguage(navigator.languages),
    () => 'en' as const,
  );
  const wanted = language ?? own;
  const isReady = useSyncExternalStore(
    onTexts,
    () => hasTexts(wanted),
    () => true,
  );
  useEffect(() => void loadTexts(wanted), [wanted]);
  // The page keeps its language until the next one is here.
  if (isReady) shown = wanted;
  return shown;
};

/** What the person chose, or the language of the browser. */
export const useLanguage = (): Language => useReadyLanguage() ?? 'en';
