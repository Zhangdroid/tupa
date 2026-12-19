import { describe, expect, it } from 'vite-plus/test';

import { LOCALES, messages, pickLocale } from './messages';

describe('card messages', () => {
  const keys = Object.keys(messages.en).sort();

  it.each(LOCALES)('has every string in %s', (locale) => {
    expect(Object.keys(messages[locale]).sort()).toEqual(keys);
    for (const value of Object.values(messages[locale])) {
      const text = typeof value === 'string' ? value : value.other;
      expect(text.trim()).not.toBe('');
      if (typeof value !== 'string') expect(value.other).toContain('{count}');
    }
  });

  it.each([
    ['en-GB', 'en'],
    ['ja-JP', 'ja'],
    ['zh', 'zh-Hans'],
    ['zh-CN', 'zh-Hans'],
    ['zh-TW', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
    ['fr-CA', 'fr'],
    ['pt-BR', 'en'],
    ['not a locale', 'en'],
    [undefined, 'en'],
  ])('maps %s to %s', (tag, locale) => {
    expect(pickLocale(tag)).toBe(locale);
  });
});
