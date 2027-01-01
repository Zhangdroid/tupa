import type { AppStanding } from '@tupa/app-web/standing';
import { monthIn } from './brief';
import {
  entryType,
  linesOf,
  mainCurrency,
  monthOf,
  readEntries,
  readTripLines,
  sumOf,
  tripType,
} from './model';

export const standing: AppStanding = {
  types: [entryType],
  trips: [tripType, 'tupa.purchase', 'tupa.participant'],
  async read(records, { day, user, zones, currency: { chosen, usual }, ratesFor }) {
    const entries = readEntries(records);
    const lines = linesOf(entries, readTripLines(records, { me: user.id, zones }), day);
    const { spent } = monthIn(lines, monthOf(day), day);
    if (!spent.length) return undefined;
    const currency = mainCurrency(entries, chosen, usual);
    const days = Map.groupBy(spent, (line) => line.currency);
    days.delete(currency);
    const rates = await ratesFor(
      // The newest day stands first.
      [...days].map(([from, some]) => ({
        ...{ from, to: currency, start: some.at(-1)!.day, end: some[0]!.day },
      })),
    );
    return { say: 'spent', minor: sumOf(spent, currency, rates(currency)).minor, currency };
  },
};
