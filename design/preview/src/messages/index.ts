import { useSearch } from '@tanstack/react-router';
import { en, type Messages } from './en';
import { zhHans } from './zh-Hans';

const translations = { en, 'zh-Hans': zhHans } satisfies Record<string, Messages>;
export type Language = keyof typeof translations;

/** The language comes from `?lang=`, so the server renders the right one. English is the default. */
export const readLanguage = (search: Record<string, unknown>): { lang?: 'zh-Hans' } =>
  search.lang === 'zh-Hans' ? { lang: 'zh-Hans' } : {};

export const useLanguage = (): Language => useSearch({ from: '__root__' }).lang ?? 'en';
export const useMessages = (): Messages => translations[useLanguage()];
export const messagesFor = (language: Language = 'en'): Messages => translations[language];
