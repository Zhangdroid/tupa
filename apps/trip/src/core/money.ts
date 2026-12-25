import { numberFormat } from '@tupa/schemas/formats';
import {
  contributions,
  equalShares,
  fractionDigits,
  positions,
  type Purchase,
  type Repayment,
} from '@tupa/schemas/finance';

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

/** What someone typed for one person. Nothing is a part too. Undefined while it is empty or wrong. */
export const parseShare = (text: string, currency: string) =>
  /^\s*0+(?:[.,]0*)?\s*$/.test(text) ? 0 : parseAmount(text, currency);

type Shares = Purchase['shares'];
/**
 * Splits an amount. Whoever has an amount of their `own` gets that, and the others share the rest
 * equally. `left` is what nobody has yet, or below zero what is too much.
 */
export function splitShares(
  total: number,
  sharedBy: readonly string[],
  own: Readonly<Record<string, number | undefined>> = {},
): { shares: Shares; left: number } {
  const set = sharedBy.flatMap((participant) => {
    const minor = own[participant];
    return minor === undefined ? [] : [{ participant, minor }];
  });
  const others = sharedBy.filter((id) => own[id] === undefined);
  const rest = total - set.reduce((sum, { minor }) => sum + minor, 0);
  if (!others.length) return { shares: set, left: rest };
  const equal =
    rest > 0 ? equalShares(rest, others) : others.map((participant) => ({ participant, minor: 0 }));
  return { shares: [...set, ...equal], left: Math.min(rest, 0) };
}
/** Whether it is more than a unit that could not be divided. */
export function isUneven(shares: Shares) {
  const all = shares.map(({ minor }) => minor);
  return Math.max(...all) - Math.min(...all) > 1;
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

export interface Transfer {
  from: string;
  to: string;
  currency: string;
  minor: number;
  /** What to record once the money has moved. Debts in both directions cancel out. */
  repayments: Omit<Repayment, 'day'>[];
}

/** Who still owes whom, one line for each pair of people and currency. */
export function transfers(
  purchases: readonly { id: string; purchase: Purchase }[],
  repayments: readonly Repayment[],
): Transfer[] {
  const pairs = new Map<string, Omit<Repayment, 'day'>[]>();
  for (const { id, purchase } of purchases) {
    const left = positions(id, purchase, repayments);
    const payers = contributions(purchase).map((row) => row.participant);
    const creditors = [...left].filter(([who, net]) => net > 0 && payers.includes(who));
    for (const [from, net] of left) {
      let debt = -net;
      for (const creditor of creditors) {
        const minor = Math.min(debt, creditor[1]);
        if (minor <= 0) continue;
        debt -= minor;
        creditor[1] -= minor;
        const key = [purchase.currency, ...[from, creditor[0]].sort()].join('|');
        const list = pairs.get(key) ?? [];
        list.push({ currency: purchase.currency, purchaseId: id, from, to: creditor[0], minor });
        pairs.set(key, list);
      }
    }
  }
  const result: Transfer[] = [];
  for (const [key, list] of pairs) {
    const [currency, a, b] = key.split('|') as [string, string, string];
    const net = list.reduce((sum, row) => sum + (row.from === a ? row.minor : -row.minor), 0);
    if (net === 0) continue;
    result.push({
      currency,
      from: net > 0 ? a : b,
      to: net > 0 ? b : a,
      minor: Math.abs(net),
      repayments: list,
    });
  }
  return result.sort((x, y) => y.minor - x.minor);
}

/** How much one unit of a currency was worth on a day. Undefined when nobody knows. */
export type RateOf = (currency: string, day: string) => number | undefined;

/** The same amount in another currency, in its minor units. */
export const convert = (minor: number, from: string, to: string, rate: number) =>
  Math.round((minor / 10 ** fractionDigits(from)) * rate * 10 ** fractionDigits(to));

/**
 * Enough of a weak currency to be worth something in the other one. One yen is less than a cent,
 * which says nothing about the rate.
 */
export const exampleAmount = (rate = 1) => String(10 ** Math.max(0, Math.floor(-Math.log10(rate))));

/** Everything spent, in one currency. Undefined while a rate is missing. */
export function totalIn(
  purchases: readonly Purchase[],
  currency: string,
  rateOf: RateOf,
): number | undefined {
  let total = 0;
  for (const purchase of purchases) {
    const rate = purchase.currency === currency ? 1 : rateOf(purchase.currency, purchase.day);
    if (rate === undefined) return undefined;
    total += convert(purchase.totalMinor, purchase.currency, currency, rate);
  }
  return total;
}

/**
 * The same debts with one line for each pair of people, in one currency. Each debt is worth what
 * it was on the day of its expense. Paying the line settles all the debts behind it, which keep
 * their own currency. Undefined while a rate is missing.
 */
export function transfersIn(
  owed: readonly Transfer[],
  purchases: readonly { id: string; purchase: Purchase }[],
  currency: string,
  rateOf: RateOf,
): Transfer[] | undefined {
  const dayOf = new Map(purchases.map(({ id, purchase }) => [id, purchase.day]));
  const pairs = new Map<string, Transfer>();
  for (const transfer of owed) {
    const [a, b] = [transfer.from, transfer.to].sort() as [string, string];
    const pair = pairs.get(`${a}|${b}`) ?? { from: a, to: b, currency, minor: 0, repayments: [] };
    for (const row of transfer.repayments) {
      const rate = row.currency === currency ? 1 : rateOf(row.currency, dayOf.get(row.purchaseId)!);
      if (rate === undefined) return undefined;
      const minor = convert(row.minor, row.currency, currency, rate);
      pair.minor += row.from === a ? minor : -minor;
      pair.repayments.push(row);
    }
    pairs.set(`${a}|${b}`, pair);
  }
  return [...pairs.values()]
    .map((pair) =>
      pair.minor < 0 ? { ...pair, from: pair.to, to: pair.from, minor: -pair.minor } : pair,
    )
    .sort((x, y) => y.minor - x.minor);
}

/**
 * What one person's part of the expenses comes to, in one currency. Undefined while a rate is
 * missing, or without a rate when something was paid in another currency.
 */
export function shareIn(
  purchases: readonly Purchase[],
  person: string,
  currency: string,
  rateOf: RateOf = () => undefined,
): number | undefined {
  let total = 0;
  for (const { currency: from, day, shares } of purchases) {
    const minor = shares.find(({ participant }) => participant === person)?.minor ?? 0;
    const rate = from === currency ? 1 : rateOf(from, day);
    if (!minor) continue;
    if (rate === undefined) return undefined;
    total += convert(minor, from, currency, rate);
  }
  return total;
}

/** What someone gets back in all, or owes when it is negative. One amount for each currency. */
export function standing(owed: readonly Transfer[], person: string) {
  const net = new Map<string, number>();
  for (const { from, to, currency, minor } of owed) {
    const change = to === person ? minor : from === person ? -minor : 0;
    if (change) net.set(currency, (net.get(currency) ?? 0) + change);
  }
  return [...net].filter(([, minor]) => minor);
}

/** Money that went from one person to another on a day, with every payment behind it. */
export interface Repaid<R> {
  key: string;
  from: string;
  to: string;
  currency: string;
  minor: number;
  day: string;
  records: R[];
}

/** One line for what two people settled on one day. Debts in both directions cancel out. */
export function repaid<R extends { payload: { repayment: Repayment } }>(
  repayments: readonly R[],
): Repaid<R>[] {
  const groups = Map.groupBy(repayments, ({ payload: { repayment } }) =>
    [repayment.day, repayment.currency, ...[repayment.from, repayment.to].sort()].join('|'),
  );
  return [...groups]
    .map(([key, records]) => {
      const [day, currency, a, b] = key.split('|') as [string, string, string, string];
      const net = records.reduce(
        (sum, { payload: { repayment } }) =>
          sum + (repayment.from === a ? repayment.minor : -repayment.minor),
        0,
      );
      const [from, to] = net < 0 ? [b, a] : [a, b];
      return { key, from, to, currency, minor: Math.abs(net), day, records };
    })
    .sort((x, y) => y.day.localeCompare(x.day) || y.minor - x.minor);
}
