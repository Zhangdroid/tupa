import { useLocale } from '@tupa/app-web/i18n';
import { useMemo } from 'react';

/** Every currency for a `SelectField`. The likely ones come first. */
export function useCurrencies(likely: readonly (string | undefined)[]) {
  const locale = useLocale();
  const near = [...new Set([...likely, 'USD', 'EUR'])].filter((code) => code !== undefined);
  return useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'currency' });
    const codes = Intl.supportedValuesOf('currency').filter((code) => !near.includes(code));
    return [...near, ...codes].map((value) => ({
      value,
      label: value,
      detail: names.of(value) ?? value,
    }));
    // The codes say what is likely, not the array.
  }, [locale, near.join()]);
}
