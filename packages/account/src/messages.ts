import type { Language } from './languages';
import en, { type AccountMessages } from './messages/en';
import zhHans from './messages/zh-Hans';

export type { AccountMessages };

const loaded = new Map<string, AccountMessages>([
  ['en', en],
  ['zh-Hans', zhHans],
]);
const loaders: Partial<Record<Language, () => Promise<{ default: AccountMessages }>>> = {
  'zh-Hant': () => import('./messages/zh-Hant'),
  ja: () => import('./messages/ja'),
  ko: () => import('./messages/ko'),
  fr: () => import('./messages/fr'),
  de: () => import('./messages/de'),
  es: () => import('./messages/es'),
};

/** Fetches the account texts of a language, so that `accountMessages` has them. */
export async function loadAccountMessages(language: Language): Promise<void> {
  const load = loaders[language];
  if (load && !loaded.has(language)) loaded.set(language, (await load()).default);
}

/** English stands in for a language that is not loaded or that we do not have. */
export const accountMessages = (language: string): AccountMessages => loaded.get(language) ?? en;
