import { createContext, use, useMemo, type ReactNode } from 'react';

import { format, type Catalog, type Locale, type Params, type Translation } from './catalog';

export type Translate<C extends Catalog> = (key: keyof C & string, params?: Params) => string;

export type I18n<C extends Catalog> = {
  readonly locale: Locale;
  readonly t: Translate<C>;
};

/**
 * Binds an app's catalogs to React. The source catalog defines the keys; each
 * other locale is checked against it at compile time.
 */
export function createI18n<C extends Catalog>(
  source: C,
  translations: Partial<Record<Locale, Translation<C>>>,
) {
  const Context = createContext<I18n<C> | null>(null);

  function I18nProvider({
    locale,
    children,
  }: {
    readonly locale: Locale;
    readonly children: ReactNode;
  }) {
    const value = useMemo<I18n<C>>(() => {
      const catalog: Translation<C> = translations[locale] ?? source;
      return {
        locale,
        t: (key, params) => format(locale, catalog[key] ?? source[key] ?? key, params),
      };
    }, [locale]);
    return <Context value={value}>{children}</Context>;
  }

  function useI18n(): I18n<C> {
    const value = use(Context);
    if (!value) throw new Error('useI18n must be called inside <I18nProvider>.');
    return value;
  }

  return { I18nProvider, useI18n };
}
