/** The locales every Tupa app ships. The first is the source language. */
export const locales = ['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr', 'de', 'es'] as const;
export type Locale = (typeof locales)[number];

/**
 * A message is a whole sentence with `{name}` placeholders, or a set of plural
 * forms chosen by the `count` parameter (CLDR categories; `other` is required).
 */
export type Plural = { readonly other: string } & Partial<
  Record<'zero' | 'one' | 'two' | 'few' | 'many', string>
>;
export type Message = string | Plural;
export type Catalog = Readonly<Record<string, Message>>;
export type Params = Readonly<Record<string, string | number>>;

/** Other locales must translate every key of the source catalog, no more. */
export type Translation<C extends Catalog> = { readonly [K in keyof C]: Message };

/** Picks the supported locale closest to a BCP 47 tag such as `zh-Hant-TW` or `pt-BR`. */
export function matchLocale(tag: string): Locale {
  const lower = tag.toLowerCase();
  if (lower.startsWith('zh')) {
    const traditional = /hant|-tw|-hk|-mo/.test(lower);
    return traditional ? 'zh-Hant' : 'zh-Hans';
  }
  const base = lower.split('-')[0];
  return locales.find((l) => l === base) ?? 'en';
}

type Category = keyof Plural;

/**
 * The CLDR plural category of a count. Hermes on iOS has no Intl.PluralRules,
 * so the supported locales' cardinal rules are written out as a fallback.
 */
export function pluralCategory(locale: Locale, count: number): Category {
  const Rules = (Intl as { PluralRules?: typeof Intl.PluralRules }).PluralRules;
  if (Rules !== undefined) return Rules.prototype.select.call(new Rules(locale), count) as Category;
  const n = Math.abs(count);
  const whole = Number.isInteger(n);
  switch (locale) {
    case 'zh-Hans':
    case 'zh-Hant':
    case 'ja':
    case 'ko':
      return 'other';
    case 'fr':
      // 0 and 1, and anything below 2: "0 jour", "1,5 jour".
      return n < 2 ? 'one' : 'other';
    default:
      // en, de, es: only the integer 1 is singular.
      return whole && n === 1 ? 'one' : 'other';
  }
}

export function format(locale: Locale, message: Message, params: Params = {}): string {
  let text: string;
  if (typeof message === 'string') {
    text = message;
  } else {
    const count = Number(params.count ?? 0);
    const category = pluralCategory(locale, count);
    text = message[category] ?? message.other;
  }
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === 'number' ? new Intl.NumberFormat(locale).format(value) : value;
  });
}
