import { contributions, positions, type Purchase, type Repayment } from '@tupa/schemas/finance';

export const fractionDigits = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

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

export function amountText(minor: number, currency: string) {
  const digits = fractionDigits(currency);
  const text = String(minor).padStart(digits + 1, '0');
  return digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text;
}

export function formatMoney(
  minor: number | bigint,
  currency: string,
  locale: string,
  short = false,
) {
  const digits = fractionDigits(currency);
  const value = Number(minor) / 10 ** digits;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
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
