import type { Language } from '@tupa/account/languages';
import { loadAccountMessages } from '@tupa/account/react';

type Fetched = Exclude<Language, 'en' | 'zh-Hans'>;

const loads: ((language: Language) => Promise<unknown>)[] = [loadAccountMessages];
const ready = new Set<Language>(['en', 'zh-Hans']);
const listeners = new Set<() => void>();

/**
 * Texts of one part of the home app. English stands in for what could not be fetched. The root
 * imports every module that calls this, so that all parts are fetched together.
 */
export function texts<T>(
  en: T,
  zhHans: T,
  others: Record<Fetched, () => Promise<{ default: T }>>,
): (language: Language) => T {
  const loaded = new Map<Language, T>([
    ['en', en],
    ['zh-Hans', zhHans],
  ]);
  loads.push(async (language) => {
    if (loaded.has(language)) return;
    loaded.set(language, (await others[language as Fetched]()).default);
  });
  return (language) => loaded.get(language) ?? en;
}

export const hasTexts = (language: Language) => ready.has(language);

/** Fetches the texts of every part, so that a page never mixes two languages while it opens. */
export async function loadTexts(language: Language) {
  if (ready.has(language)) return;
  await Promise.allSettled(loads.map((load) => load(language)));
  ready.add(language);
  for (const listener of listeners) listener();
}

export const onTexts = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
