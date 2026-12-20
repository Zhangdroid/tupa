import type { CloudRecord } from '@tupa/schemas';
import { isFinancial } from '@tupa/schemas/finance';
import { settlementPreview } from '@tupa/schemas/settlement';
import { localDay, scheduledItem, tripDetails } from '@tupa/schemas/trip';
import type { OfflineReplica } from './offline';

interface Stop {
  record: CloudRecord;
  start: string;
  day: string;
  endDay?: string;
}

/** One synchronous local read on a single replica. Do not paginate the ledger in the UI. */
export function readTrip(replica: OfflineReplica) {
  const headers: CloudRecord[] = [];
  const participants: CloudRecord[] = [];
  const tasks: CloudRecord[] = [];
  const finances: CloudRecord[] = [];
  const stops: Stop[] = [];
  const unscheduled: CloudRecord[] = [];
  let after = '';
  for (;;) {
    const page = replica.list({ after, limit: 100 });
    for (const record of page) {
      const { type, payload } = record;
      if (type === 'tupa.trip') headers.push(record);
      else if (type === 'tupa.participant') participants.push(record);
      else if (type === 'tupa.task') tasks.push(record);
      else if (isFinancial(type)) finances.push(record);
      else if (type === 'tupa.event' || type === 'tupa.booking') {
        const result = scheduledItem.safeParse(payload);
        if (!result.success) {
          // Older calendar events have a start but no travel time zone.
          unscheduled.push(record);
          continue;
        }
        const {
          start,
          end,
          itineraryV1: { timeZone, endTimeZone },
        } = result.data;
        stops.push({
          record,
          start,
          day: localDay(start, timeZone),
          ...(end ? { endDay: localDay(end, endTimeZone ?? timeZone) } : {}),
        });
      }
    }
    if (page.length < 100) break;
    after = page.at(-1)!.id;
  }
  if (headers.length !== 1) throw Error(headers.length ? 'ambiguous_trip' : 'trip_not_found');
  const header = headers[0]!;
  const details = tripDetails.parse(header.payload.tripV1 ?? {});
  stops.sort(
    (a, b) => Date.parse(a.start) - Date.parse(b.start) || a.record.id.localeCompare(b.record.id),
  );
  return {
    header,
    details,
    stops,
    unscheduled,
    participants,
    tasks,
    finances,
    pending: replica.status().pending,
    paused: replica.paused(),
  };
}

/** Keep the itinerary readable if a local payment conflicts with a remote edit. */
export function tripBalances(snapshot: ReturnType<typeof readTrip>) {
  const {
    details: { currency, budgetMinor },
    finances,
  } = snapshot;
  const totals = settlementPreview(finances);
  if (!currency || budgetMinor === undefined) return { totals, budget: undefined };
  const spentMinor = totals.get(currency)?.spendingMinor ?? 0n;
  return {
    totals,
    budget: {
      currency,
      limitMinor: BigInt(budgetMinor),
      spentMinor,
      remainingMinor: BigInt(budgetMinor) - spentMinor,
      excludedCurrencies: Array.from(totals.keys())
        .filter((value) => value !== currency)
        .sort(),
    },
  };
}
