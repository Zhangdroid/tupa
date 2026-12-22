/**
 * English comes first: it is the source of every text and what people see when we do not have their
 * language. Add a language here, then add its file to every `messages` folder. The tests name
 * what is missing.
 */
export const languages = ['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr', 'de', 'es'] as const;
export type Language = (typeof languages)[number];

/** Each language is written in itself, so people can find theirs in any interface. */
export const languageNames: Record<Language, string> = {
  en: 'English',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
};

/** The first browser language we have. Chinese says how it is written by its script or place. */
export function matchLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const [base, ...rest] = tag.toLowerCase().split('-');
    if (base === 'zh') {
      const traditional = rest.includes('hant') || /^(tw|hk|mo)$/.test(rest.at(-1) ?? '');
      return traditional && !rest.includes('hans') ? 'zh-Hant' : 'zh-Hans';
    }
    const match = languages.find((language) => language === base);
    if (match) return match;
  }
  return languages[0];
}
