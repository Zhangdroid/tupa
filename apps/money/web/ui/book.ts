import { homeCurrency, preferences } from '@tupa/account/preferences';
import { useAccount, usePreferences } from '@tupa/account/react';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { fractionDigits } from '@tupa/app-web/money';
import { useSnapshot } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { useRates } from '@tupa/app-web/world';
import type { IconName } from '@tupa/controls';
import { dateFormat, numberFormat } from '@tupa/schemas/formats';
import { useMemo } from 'react';
import {
  type Kind,
  lastDay,
  type Line,
  linesOf,
  mainCurrency,
  monthOf,
  readEntries,
  readLimit,
  readTripLines,
  tripNow,
} from '../core/model';

export const kindIcons: Record<Kind | 'trip', IconName> = {
  groceries: 'pot',
  food: 'bowl',
  home: 'arch',
  transport: 'train',
  shopping: 'shirt',
  health: 'medicine',
  fun: 'ticket',
  plans: 'phone',
  gifts: 'gift',
  other: 'coin',
  trip: 'suitcase',
};

/** Everything that was spent, and the currency and rates to add it up. */
export function useBook() {
  const { records, zones } = useSnapshot();
  const { state } = useAccount();
  const me = state.status === 'signed-in' ? state.user.id : undefined;
  const { currency: chosen } = usePreferences();
  const now = today();
  const book = useMemo(() => {
    const entries = readEntries(records);
    // What is known to come before this month is over belongs to it.
    const lines = linesOf(entries, readTripLines(records, { me, zones }), lastDay(monthOf(now)));
    return {
      ...{ entries, lines, today: now, limit: readLimit(records), trip: tripNow(records, now) },
      currency: mainCurrency(entries, chosen, homeCurrency(preferences.values)),
    };
  }, [records, zones, me, now, chosen]);
  const { lines, limit, currency } = book;
  const needs = useMemo(() => {
    const days = new Map<string, string[]>();
    if (limit) days.set(limit.currency, [now]);
    for (const line of lines)
      days.set(line.currency, [...(days.get(line.currency) ?? []), line.day].sort());
    days.delete(currency);
    return [...days].map(([from, all]) => ({
      ...{ from, to: currency, start: all[0]!, end: all.at(-1)! },
    }));
  }, [lines, limit, currency, now]);
  const rates = useRates(needs);
  return useMemo(
    () => ({
      ...book,
      busy: rates.busy,
      rateOf: (from: string, day: string) => rates.rate(from, currency, day),
    }),
    [book, rates, currency],
  );
}
export type Book = ReturnType<typeof useBook>;

/** Months, money and names the way this language writes them. */
export function useWords() {
  const locale = useLocale();
  const region = useRegion();
  const t = useTranslations();
  return useMemo(() => {
    const year = String(new Date().getFullYear());
    const month = (options: Intl.DateTimeFormatOptions) => (value: string) =>
      dateFormat(locale, {
        timeZone: 'UTC',
        ...options,
        ...(!value.startsWith(year) && { year: 'numeric' }),
      }).format(new Date(`${value}-01`));
    // Alone it is the other way round: 十二月 when long, 12月 when short.
    const compact = month({ month: 'short' });
    const long = locale.startsWith('zh') ? 'short' : 'long';
    return {
      month: month({ month: long }),
      /** Keep the year across New Year and each date unit with its number. */
      monthCompact: (value: string) => compact(value).replace(/(\d)([年月])/gu, '$1\u2060$2'),
      /** Under a bar, where the year would not fit. */
      monthShort: (value: string) =>
        dateFormat(locale, { timeZone: 'UTC', month: 'short' }).format(new Date(`${value}-01`)),
      /** Yen and yuan share a sign, so a currency from elsewhere gets its longer one, such as JP¥. */
      money: (minor: number, currency: string) => {
        const digits = fractionDigits(currency);
        const value = minor / 10 ** digits;
        const shown = Number.isInteger(value) ? 0 : digits;
        return numberFormat(region, {
          ...{ style: 'currency', currency, minimumFractionDigits: shown },
        }).format(value);
      },
      /** Over a bar, such as $87 or $3.8K. */
      moneyShort: (minor: number, currency: string) => {
        const value = minor / 10 ** fractionDigits(currency);
        const short = {
          ...(value < 1000
            ? { maximumFractionDigits: 0 }
            : ({ notation: 'compact', maximumSignificantDigits: 2 } as const)),
        };
        const money = { style: 'currency', currency, currencyDisplay: 'narrowSymbol' } as const;
        const said = numberFormat(region, { ...money, ...short }).format(value);
        // “2,3 mil $” is wider than a month. Every other sum on the page names the currency.
        return said.length > 7 ? numberFormat(region, short).format(value) : said;
      },
      kind: (kind: Line['kind']) => t(`kind.${kind}`),
      /** The name, or else what it was for. */
      name: ({ title, kind }: Pick<Line, 'title' | 'kind'>) => title || t(`kind.${kind}`),
    };
  }, [locale, region, t]);
}
