import { matchLanguage, type Language } from '@tupa/account/languages';
import { preferences, regional } from '@tupa/account/preferences';
import { usePreferences, useRegion as useRegionOf } from '@tupa/account/react';
import { useEffect, useState, type ReactNode } from 'react';
import { IntlProvider, useLocale } from 'use-intl';

export { useFormatter, useLocale, useTranslations } from 'use-intl';
export { languages, languageNames, type Language } from '@tupa/account/languages';

/**
 * The language of the app with the region of the reader and what they chose, for `Intl` and the
 * controls. It decides between 12 and 24 hours, the first day of the week and the degrees.
 */
export const useRegion = () => useRegionOf(useLocale());
/** The same outside of a component. It does not follow later changes. */
export const withRegion = (locale: string) => regional(locale, preferences.values);

type Messages = Record<string, unknown>;
/** One loader for each language, so a visitor downloads only the one they read. */
export type MessageLoaders = Record<Language, () => Promise<Messages>>;

/**
 * Loads the chosen language and shows nothing until it is ready. Apps on one server share an
 * origin, so choosing a language in one app chooses it in all of them.
 */
export function LanguageProvider({
  loaders,
  timeZone,
  children,
}: {
  loaders: MessageLoaders;
  timeZone?: string;
  children: ReactNode;
}) {
  const { language: choice } = usePreferences();
  const [loaded, setLoaded] = useState<{ language: Language; messages: Messages }>();
  const [detected, setDetected] = useState<Language>();

  useEffect(() => {
    const detect = () => setDetected(matchLanguage(navigator.languages));
    detect();
    addEventListener('languagechange', detect);
    return () => removeEventListener('languagechange', detect);
  }, []);

  const language = choice ?? detected;
  useEffect(() => {
    if (!language) return;
    let current = true;
    void loaders[language]().then((messages) => {
      if (!current) return;
      document.documentElement.lang = language;
      setLoaded({ language, messages });
    });
    return () => {
      current = false;
    };
  }, [language, loaders]);

  if (!loaded) return null;
  return (
    <IntlProvider
      locale={loaded.language}
      messages={loaded.messages}
      timeZone={timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
    >
      {children}
    </IntlProvider>
  );
}
