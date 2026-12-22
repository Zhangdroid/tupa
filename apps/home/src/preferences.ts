import { matchLanguage } from '@tupa/account/languages';
import { usePreferences } from '@tupa/account/react';
import { useSyncExternalStore } from 'react';

const subscribe = (listener: () => void) => {
  addEventListener('languagechange', listener);
  return () => removeEventListener('languagechange', listener);
};

/** What the person chose, or the language of the browser. */
export const useLanguage = () => {
  const { language } = usePreferences();
  const own = useSyncExternalStore(
    subscribe,
    () => matchLanguage(navigator.languages),
    () => 'en' as const,
  );
  return language ?? own;
};
