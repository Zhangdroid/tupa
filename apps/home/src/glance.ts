import { daysBetween, today } from '@tupa/app-web/time';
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
    const { startDay, endDay = startDay } = tripV1;
    const now = dayIn(tripV1.timeZone);
    if (now > endDay) return [];
    const trip: TripAhead =
      now < startDay
        ? { title, days: daysBetween(now, startDay) }
        : { title, day: daysBetween(startDay, now) + 1, of: daysBetween(startDay, endDay) + 1 };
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
