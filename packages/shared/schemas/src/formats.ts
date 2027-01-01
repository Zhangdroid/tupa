/**
 * Making an `Intl` format takes far longer than using it, and a page with many days or amounts asks
 * for the same few again and again. A time zone can come from outside, so the store has a limit.
 */
const LIMIT = 200;

function kept<Options, Format>(make: (locale: string, options: Options) => Format) {
  const formats = new Map<string, Format>();
  return (locale: string, options: Options) => {
    const key = JSON.stringify([locale, options]);
    let format = formats.get(key);
    if (!format) {
      format = make(locale, options);
      if (formats.size >= LIMIT) formats.clear();
      formats.set(key, format);
    }
    return format;
  };
}

export const dateFormat = kept(
  (locale, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options),
);
export const numberFormat = kept(
  (locale, options: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options),
);
