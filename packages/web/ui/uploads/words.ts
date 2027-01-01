import { numberFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import { useLocale, useRegion, useTranslations } from '../../core/i18n';
import type { UploadTexts } from './panel';

/** The words of `UploadPanel` in the language of the app. */
export function useUploadWords(): { text: UploadTexts; bytes: (count: number) => string } {
  const t = useTranslations('upload');
  const language = useLocale();
  const region = useRegion();
  return useMemo(() => {
    /** The main words stand between asterisks, as `Words` of the controls reads them. */
    const strong = (key: 'adding' | 'offline' | 'full' | 'failed', values = {}) =>
      t.markup(key, { ...values, b: (words) => `*${words}*` });
    const text: UploadTexts = {
      gap: /^(zh|ja)/.test(language) ? '' : ' ',
      letGo: t('letGo'),
      adding: (at, all) => strong('adding', { at, all }),
      left: (size) => t('left', { size }),
      mayClose: t('mayClose'),
      stayOpen: t('stayOpen'),
      waitsOffline: (count) => strong('offline', { count }),
      waitsHint: t('offlineBody'),
      isFull: strong('full'),
      fullHint: (count) => t('fullBody', { count }),
      binToo: t('binToo'),
      signedOut: t('signedOut'),
      addedToast: (added, known) =>
        !known
          ? t('done', { count: added })
          : !added
            ? t('known', { count: known })
            : t('doneKnown', { added, known }),
      wasHere: (name) => t('knownOne', { name }),
      notAdded: (count) => strong('failed', { count }),
      notMoved: t('notUndone'),
      reason: {
        large: (size) => t('large', { size }),
        empty: () => t('empty'),
        unreadable: () => t('unreadable'),
        refused: () => t('refused'),
      },
      bin: t('bin'),
      retry: t('retry'),
      skip: t('skip'),
    };
    const bytes = (count: number) => {
      const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
      const step = count < 1000 ? 0 : Math.min(4, Math.floor(Math.log10(count) / 3));
      const value = count / 1000 ** step;
      return numberFormat(region, {
        style: 'unit',
        unit: units[step]!,
        unitDisplay: step ? 'short' : 'long',
        maximumFractionDigits: value < 10 && step ? 1 : 0,
      })
        .format(value)
        .replaceAll(' ', '\u00a0');
    };
    return { text, bytes };
  }, [t, language, region]);
}
