import { describe, expect, it } from 'vite-plus/test';

import { format, matchLocale, pluralCategory } from './catalog';

describe('format', () => {
  it('fills placeholders and formats numbers for the locale', () => {
    expect(format('en', 'You owe {name} {amount}.', { name: 'Mia', amount: '$43.00' })).toBe(
      'You owe Mia $43.00.',
    );
    expect(format('de', '{count} Tage', { count: 1200 })).toBe('1.200 Tage');
  });

  it('picks the plural form by count', () => {
    const days = { one: '{count} day left', other: '{count} days left' };
    expect(format('en', days, { count: 1 })).toBe('1 day left');
    expect(format('en', days, { count: 12 })).toBe('12 days left');
    expect(format('ja', { other: 'あと{count}日' }, { count: 1 })).toBe('あと1日');
  });
});

describe('matchLocale', () => {
  it.each([
    ['zh-CN', 'zh-Hans'],
    ['zh-Hant-TW', 'zh-Hant'],
    ['zh-HK', 'zh-Hant'],
    ['ja-JP', 'ja'],
    ['pt-BR', 'en'],
    ['fr-CA', 'fr'],
  ] as const)('%s → %s', (tag, locale) => {
    expect(matchLocale(tag)).toBe(locale);
  });
});

describe('pluralCategory without Intl.PluralRules', () => {
  it('falls back to written-out rules', () => {
    const intl = Intl as { PluralRules?: unknown };
    const saved = intl.PluralRules;
    intl.PluralRules = undefined;
    try {
      expect(pluralCategory('en', 1)).toBe('one');
      expect(pluralCategory('en', 2)).toBe('other');
      expect(pluralCategory('en', 1.5)).toBe('other');
      expect(pluralCategory('fr', 0)).toBe('one');
      expect(pluralCategory('fr', 1.5)).toBe('one');
      expect(pluralCategory('ja', 1)).toBe('other');
    } finally {
      intl.PluralRules = saved;
    }
  });
});
