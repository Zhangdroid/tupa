import { useTranslations } from '@tupa/app-web/i18n';
import type { CloudRecord } from '@tupa/schemas';
import { settlementPreview } from '@tupa/schemas/settlement';
import { useMemo } from 'react';
import type { TripView } from '../../core/model';
import { totalIn, transfers, transfersIn } from '../../core/money';
import { useTripRates } from './rates';

/** What was spent and who owes whom, in one currency when the trip settles in one. */
export function useSettled(trip: TripView) {
  const { currency, settleCurrency } = trip.details;
  const rates = useTripRates(trip, settleCurrency);
  const { rateOf, needs } = rates;
  const settled = useMemo(() => {
    const active = trip.repayments.filter((repayment) => !repayment.reversed);
    const bills = trip.purchases.map((record) => ({
      id: record.id,
      purchase: record.payload.purchase,
    }));
    const each = transfers(
      bills,
      active.map((record) => record.payload.repayment),
    );
    if (settleCurrency) {
      const spent = totalIn(
        bills.map(({ purchase }) => purchase),
        settleCurrency,
        rateOf,
      );
      const together = transfersIn(each, bills, settleCurrency, rateOf);
      if (bills.length && spent !== undefined && together)
        return {
          main: { currency: settleCurrency, spent },
          others: [],
          owed: together,
          unknown: [],
        };
    }
    const totals = settlementPreview([...trip.purchases, ...active] as unknown as CloudRecord[]);
    const first = currency && totals.has(currency) ? currency : totals.keys().next().value;
    return {
      main: first
        ? { currency: first, spent: Number(totals.get(first)!.spendingMinor) }
        : undefined,
      others: [...totals].filter(([code]) => code !== first),
      owed: each,
      unknown: needs.filter(({ from, end }) => settleCurrency && !rateOf(from, end)),
    };
  }, [trip, currency, settleCurrency, rateOf, needs]);
  return { ...settled, ...rates };
}

/** A sentence about two people, which speaks to the person who reads it. */
export function useBetween(trip: TripView) {
  const t = useTranslations('money');
  const me = trip.me?.id;
  const nameOf = (id: string) =>
    trip.people.find((person) => person.id === id)?.payload.name ?? '?';
  return (
    from: string,
    to: string,
    [others, fromMe, toMe]: [
      'owes' | 'repaidTo',
      'youOwe' | 'repaidByYou',
      'owesYou' | 'repaidToYou',
    ],
  ) => t(from === me ? fromMe : to === me ? toMe : others, { from: nameOf(from), to: nameOf(to) });
}
