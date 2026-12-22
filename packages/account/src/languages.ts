/**
 * English comes first: it is the source of every text and what people see when we do not have their
 * language. Add a language here, then add its file to every `messages` folder. The tests name
 * what is missing.
 */
export const languages = ['en', 'zh-Hans'] as const;
export type Language = (typeof languages)[number];

/** Each language is written in itself, so people can find theirs in any interface. */
export const languageNames: Record<Language, string> = { en: 'English', 'zh-Hans': '简体中文' };

/** The first browser language we have. Any kind of Chinese reads better than English does. */
export function matchLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0]!;
    const match = languages.find((language) => language.toLowerCase().split('-')[0] === base);
    if (match) return match;
  }
  return languages[0];
}
