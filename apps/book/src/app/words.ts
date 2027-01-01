import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { today } from '@tupa/app-web/time';
import { dateFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import { progress, type Book } from '../core/model';

/** What is said about a book in more than one place. */
export function useWords() {
  const locale = useLocale();
  const t = useTranslations('book');
  return useMemo(() => {
    const format = (options: Intl.DateTimeFormatOptions) => {
      const { format } = dateFormat(locale, { timeZone: 'UTC', ...options });
      return (day: string) => format(new Date(day));
    };
    const near = format({ month: 'long', day: 'numeric' });
    const far = format({ month: 'long', day: 'numeric', year: 'numeric' });
    const { format: percent } = new Intl.NumberFormat(locale, { style: 'percent' });
    return {
      /** The year only where it is not this one. */
      day: (value: string) => (value.slice(0, 4) === today().slice(0, 4) ? near : far)(value),
      percent,
      /** How far someone is, in the shortest words. */
      place(book: Book) {
        if (book.file.done) return t('done');
        if (!book.page) return t('unread');
        // Nobody who has begun is at nothing.
        return percent(Math.max(0.01, Math.floor(progress(book) * 100) / 100));
      },
    };
  }, [locale, t]);
}
