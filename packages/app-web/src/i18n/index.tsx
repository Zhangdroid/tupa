import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { languages, matchLanguage, type Language } from './languages';

export { useFormatter, useLocale, useTranslations } from 'use-intl';
export { languages, languageNames, matchLanguage, type Language } from './languages';

/**
 * The language of the app with the region of the reader, which decides between 12 and 24 hours and
 * between Celsius and Fahrenheit.
 */
export const withRegion = (locale: string) =>
  navigator.languages.find((own) => own.split('-')[0] === locale.split('-')[0]) ?? locale;

type Messages = Record<string, unknown>;
/** One loader for each language, so a visitor downloads only the one they read. */
export type MessageLoaders = Record<Language, () => Promise<Messages>>;

interface LanguageChoice {
  /** `undefined` follows the browser. */
  choice: Language | undefined;
  choose: (language: Language | undefined) => void;
}
const Context = createContext<LanguageChoice | null>(null);
const STORAGE_KEY = 'tupa.language';

const saved = () => {
  try {
    return languages.find((language) => language === localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
};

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
  const [choice, setChoice] = useState<Language | undefined>();
  const [loaded, setLoaded] = useState<{ language: Language; messages: Messages }>();
  const [detected, setDetected] = useState<Language>();

  useEffect(() => {
    const detect = () => {
      setChoice(saved());
      setDetected(matchLanguage(navigator.languages));
    };
    detect();
    addEventListener('storage', detect);
    addEventListener('languagechange', detect);
    return () => {
      removeEventListener('storage', detect);
      removeEventListener('languagechange', detect);
    };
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

  const value = useMemo<LanguageChoice>(
    () => ({
      choice,
      choose(next) {
        setChoice(next);
        try {
          if (next) localStorage.setItem(STORAGE_KEY, next);
          else localStorage.removeItem(STORAGE_KEY);
        } catch {
          // Private browsing can refuse storage. The choice still applies until the page closes.
        }
      },
    }),
    [choice],
  );

  if (!loaded) return null;
  return (
    <Context value={value}>
      <IntlProvider
        locale={loaded.language}
        messages={loaded.messages}
        timeZone={timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
      >
        {children}
      </IntlProvider>
    </Context>
  );
}

export function useLanguageChoice() {
  const value = use(Context);
  if (!value) throw Error('LanguageProvider is missing');
  return value;
}
