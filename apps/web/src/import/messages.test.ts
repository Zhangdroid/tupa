import { describe, expect, it } from 'vite-plus/test';

import { en, messagesFor } from './messages';

describe('messagesFor', () => {
  const base = { app: 'Tupa', tripApp: 'Tupa Trip' };

  it('uses the first supported language, falling back to English', () => {
    expect(messagesFor(['zh-CN', 'en'], base).locale).toBe('zh-Hans');
    expect(messagesFor(['pt-BR', 'zh-TW'], base).locale).toBe('zh-Hant');
    expect(messagesFor(['pt-BR'], base).locale).toBe('en');
    expect(messagesFor([], base).locale).toBe('en');
  });

  it('fills the app names and plural counts', () => {
    const { t } = messagesFor(['en'], base);
    expect(t('open.button')).toBe('Open in Tupa Trip');
    expect(t('add.title', { count: 1 })).toBe('One thing to add');
    expect(t('add.title', { count: 3 })).toBe('3 things to add');
  });

  it('falls back to English for locales without a translation yet', () => {
    const { t } = messagesFor(['zh-TW'], base);
    expect(t('open.button')).toBe('Open in Tupa Trip');
  });

  it('writes every message as whole text with no leftover placeholders', () => {
    const { t } = messagesFor(['en'], { ...base, trip: 'Japan', count: 2 });
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(t(key)).not.toMatch(/\{\w+\}/);
    }
  });
});
