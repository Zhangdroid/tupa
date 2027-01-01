import { fractionDigits } from '@tupa/schemas/finance';
import { numberFormat } from '@tupa/schemas/formats';

export { amountText, fractionDigits } from '@tupa/schemas/finance';

/** Reads what someone typed, such as `1,280.5` or `12,50`. Returns undefined if it is not an amount. */
export function parseAmount(text: string, currency: string): number | undefined {
  const digits = fractionDigits(currency);
  const clean = text.replace(/[\s\u00a0'’]/g, '');
  const separator = /[.,](?=\d*$)/.exec(clean);
  const tail = separator ? clean.slice(separator.index + 1) : '';
  // One separator followed by three digits groups thousands, unless the currency has three decimals.
  const grouped = separator && tail.length === 3 && digits !== 3;
  const whole = separator && !grouped ? clean.slice(0, separator.index) : clean;
  const fraction = separator && !grouped ? tail : '';
  if (!/^\d{1,3}([.,]\d{3})+$|^\d+$/.test(whole) || fraction.length > digits) return undefined;
  const minor = Number(whole.replace(/[.,]/g, '') + fraction.padEnd(digits, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : undefined;
}

/** Dollars, and yen and yuan, share a sign. */
const shared = new Set(['JPY', 'CNY', 'AUD', 'CAD', 'HKD', 'MXN', 'NZD', 'SGD', 'TWD']);

/**
 * JP¥ beside ¥ in Chinese, and CN¥ beside ¥ in English, so that nobody takes yen for yuan. A plain $
 * is the US dollar, except in Traditional Chinese, where it is the one of Taiwan.
 */
const display = (currency: string, locale: string) =>
  shared.has(currency) || (currency === 'USD' && /^zh-(Hant|TW|HK)/.test(locale))
    ? 'symbol'
    : 'narrowSymbol';

export function formatMoney(
  minor: number | bigint,
  currency: string,
  locale: string,
  short = false,
) {
  const digits = fractionDigits(currency);
  const value = Number(minor) / 10 ** digits;
  return numberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: display(currency, locale),
    ...(short
      ? { notation: 'compact', maximumSignificantDigits: 3 }
      : { minimumFractionDigits: Number.isInteger(value) ? 0 : digits }),
  }).format(value);
}

/** How much one unit of a currency was worth on a day. Undefined when nobody knows. */
export type RateOf = (currency: string, day: string) => number | undefined;

/** The same amount in another currency, in its minor units. */
export const convert = (minor: number, from: string, to: string, rate: number) =>
  Math.round((minor / 10 ** fractionDigits(from)) * rate * 10 ** fractionDigits(to));
