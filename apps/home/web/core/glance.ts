import { dateSpan, today } from '@tupa/app-web/time';
import { useAccount } from '@tupa/account/react';
import type { Inventory, InventoryZone } from '@tupa/schemas/inventory';
import type { TripDetails } from '@tupa/schemas/trip';
import { useEffect, useState } from 'react';
import { asking } from './data/answers';

/** The trip that a person is on, or else the next one. */
export interface TripAhead {
  title: string;
  /** Set during the trip: which day of how many. */
  day?: number;
  of?: number;
  /** Set before the trip: how many days are left. */
  days?: number;
}

export function tripAhead(
  zones: readonly InventoryZone[],
  dayIn = (zone?: string) => today(zone),
): TripAhead | undefined {
  const ahead = zones.flatMap(({ header }) => {
    if (header?.type !== 'tupa.trip' || header.deleted) return [];
    const { title, tripV1 } = header.payload as { title?: unknown; tripV1?: TripDetails };
    if (typeof title !== 'string' || !tripV1?.startDay || tripV1.archived) return [];
    const phase = dateSpan(tripV1.startDay, tripV1.endDay, dayIn(tripV1.timeZone));
    if (phase.kind !== 'upcoming' && phase.kind !== 'now') return [];
    const trip: TripAhead =
      phase.kind === 'upcoming'
        ? { title, days: phase.days }
        : { title, day: phase.day, of: phase.of };
    return [trip];
  });
  return ahead.toSorted((a, b) => (a.days ?? 0) - (b.days ?? 0))[0];
}

/** Kept for the next visit, so the cards say it from the first frame. */
let last: { user: string; inventory: Inventory } | undefined;

/** `undefined` until the server answers, and `null` when it does not and never did. */
export function useInventory(user: string) {
  const { account } = useAccount();
  const [inventory, setInventory] = useState<Inventory | null | undefined>(
    last?.user === user ? last.inventory : undefined,
  );
  useEffect(() => {
    if (!account) return;
    let current = true;
    asking(
      { user, key: 'inventory' },
      () => account.client.inventory(),
      ({ value }) => current && setInventory((known) => known ?? value),
    ).then(
      (value) => {
        last = { user, inventory: value };
        if (current) setInventory(value);
      },
      // The description of each app is there without it.
      () => current && setInventory((known) => known ?? null),
    );
    return () => {
      current = false;
    };
  }, [account, user]);
  return inventory;
}
