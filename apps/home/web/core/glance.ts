import { dateSpan, today } from '@tupa/app-web/time';
import { useAccount } from '@tupa/account/react';
import type { Inventory, InventoryZone } from '@tupa/schemas/inventory';
import type { TripDetails } from '@tupa/schemas/trip';
import { useEffect, useState } from 'react';
import { asking, denied, loginOf } from './data/answers';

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
interface Answer {
  login: symbol;
  user: string;
  inventory: Inventory | null;
}
let last: Answer | undefined;

/** `undefined` until the server answers, and `null` when it does not and never did. */
export function useInventory(user: string) {
  const { account } = useAccount();
  const login = loginOf(account, user);
  const [shown, show] = useState(last);
  useEffect(() => {
    if (!account || !login) return;
    let active = true;
    const current = () => active && loginOf(account, user) === login;
    const fallback = (inventory: Inventory | null) =>
      show((known) =>
        known?.login === login && known.user === user && known.inventory
          ? known
          : { user, login, inventory },
      );
    asking(
      { user, key: 'inventory', current },
      () => account.client.inventory(),
      ({ value }) => current() && fallback(value),
    ).then(
      (value) => {
        if (!current()) return;
        last = { user, login, inventory: value };
        show(last);
      },
      (error) => {
        if (!current()) return;
        if (denied(error)) {
          if (last?.login === login) last = undefined;
          show({ login, user, inventory: null });
        } else fallback(null);
      },
    );
    return () => {
      active = false;
    };
  }, [account, login, user]);
  return shown?.user === user && shown.login === login ? shown.inventory : undefined;
}
