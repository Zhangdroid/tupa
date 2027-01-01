import { useRates } from '@tupa/app-web/world';
import { useMemo } from 'react';
import type { TripView } from '../../core/model';
import type { RateOf } from '../../core/money';

/** The currencies of a trip other than this one, and what they were worth in it. */
export function useTripRates(trip: TripView, currency: string | undefined) {
  const { rates: typed } = trip.details;
  const own = trip.details.settleCurrency === currency;
  const needs = useMemo(() => {
    const days = new Map<string, string[]>();
    for (const { payload } of trip.purchases) {
      const { purchase } = payload;
      if (purchase.currency !== currency)
        days.set(purchase.currency, [...(days.get(purchase.currency) ?? []), purchase.day].sort());
    }
    return [...days].map(([from, all]) => ({
      from,
      to: currency ?? from,
      start: all[0]!,
      end: all.at(-1)!,
    }));
  }, [trip.purchases, currency]);
  const { rate, busy } = useRates(needs);
  return useMemo(() => {
    /** A rate that a person typed counts for every day. */
    const rateOf: RateOf = (from, day) =>
      (own ? typed?.[from] : undefined) ?? (currency ? rate(from, currency, day) : undefined);
    return { needs, rateOf, found: rate, busy };
  }, [needs, rate, busy, typed, own, currency]);
}
