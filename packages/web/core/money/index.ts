import { core } from '@tupa/sdk/core';
import {
  fractionDigits,
  shareParticipants,
  weightedShares as allocate,
} from '@tupa/schemas/finance';
import { numberFormat } from '@tupa/schemas/formats';

export { amountText, fractionDigits } from '@tupa/schemas/finance';

/** Explicit amounts keep their input order. Remainders follow stable participant IDs. */
export function splitShares(
  total: number,
  sharedBy: readonly string[],
  own: Readonly<Record<string, number | undefined>> = {},
) {
  const shares = sharedBy.flatMap((participant) => {
    const minor = own[participant];
    return minor === undefined ? [] : [{ participant, minor }];
  });
  const fixed = shares.reduce((sum, { minor }) => sum + BigInt(minor), 0n);
  // Even a draft whose explicit shares exceed the wire range must report an overage.
  const subtotal = fixed > 0x7fff_ffff_ffff_ffffn ? 0x7fff_ffff_ffff_ffffn : fixed;
  const others = sharedBy.filter((id) => own[id] === undefined);
  const remaining = total - Number(fixed);
  const ids = remaining > 0 && others.length ? shareParticipants(remaining, others) : others.sort();
  const amount = (rank: number) =>
    Number(core().tupa_share(BigInt(total), subtotal, ids.length, rank));
  ids.forEach((participant, rank) => shares.push({ participant, minor: amount(rank) }));
  return { shares, left: amount(-1) };
}

/** Use the same exact quotients and remainder ranks as the native importers. */
export function weightedShares(
  total: number,
  rows: readonly { participant: string; weight: number }[],
) {
  return allocate(total, rows, (amount, weight, sum) => {
    if (sum > 0x7fff_ffff_ffff_ffffn) return undefined;
    return {
      base: core().tupa_portion(amount, weight, sum, 0),
      remainder: core().tupa_portion(amount, weight, sum, 1),
    };
  });
}

export function isUneven(shares: readonly { minor: number }[]) {
  const all = shares.map(({ minor }) => minor);
  return all.length > 0 && !!core().tupa_uneven(BigInt(Math.min(...all)), BigInt(Math.max(...all)));
}

// Send up to eight unmodified UTF-16 units per call. Only the last chunk
// supplies the currency scale so groups can span any chunk boundary.
function readMinor(text: string, currency: string, share: boolean) {
  if (!text) return undefined;
  const digits = fractionDigits(currency);
  function word(offset: number) {
    const lo = text.charCodeAt(offset) | (text.charCodeAt(offset + 1) << 16);
    const hi = text.charCodeAt(offset + 2) | (text.charCodeAt(offset + 3) << 16);
    return BigInt(lo >>> 0) | (BigInt(hi) << 32n);
  }
  let state = 0n;
  for (let offset = 0; offset < text.length; offset += 8) {
    const count = Math.min(8, text.length - offset);
    const scale = offset + count === text.length ? digits : -1;
    state = core().tupa_amount(state, word(offset), word(offset + 4), count, scale, Number(share));
    if (state < 0n) return undefined;
  }
  return Number(state);
}

/** Read an amount such as `1,280.5` or `12,50`. A purchase must be positive. */
export const parseAmount = (text: string, currency: string) => readMinor(text, currency, false);

/** An explicit zero is a valid share. */
export const parseShare = (text: string, currency: string) => readMinor(text, currency, true);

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
