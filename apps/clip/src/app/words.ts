import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { today } from '@tupa/app-web/time';
import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import type { Page } from '../core/model';

/** What is said about a page in more than one place. */
export function useWords() {
  const locale = useLocale();
  const t = useTranslations('common');
  return useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) => {
      const { format } = dateFormat(locale, { timeZone: 'UTC', ...options });
      return (day: string) => format(new Date(day));
    };
    const near = format({ month: locale.startsWith('zh') ? 'long' : 'short', day: 'numeric' });
    const far = format({
      ...{ month: locale.startsWith('zh') ? 'long' : 'short', day: 'numeric' },
      year: 'numeric',
    });
    /** The year only where it is not this one. */
    const day = (value: string) =>
      value === today()
        ? t('today')
        : (value.slice(0, 4) === today().slice(0, 4) ? near : far)(value);
    return {
      day,
      month: format({ month: 'long' }),
      /** Who wrote it, where and when, as far as somebody said so. */
      origin: ({ site, author, published }: Page) =>
        [author === site ? '' : author, published && day(published)].filter(Boolean).join(' · '),
    };
  }, [locale, t]);
}
