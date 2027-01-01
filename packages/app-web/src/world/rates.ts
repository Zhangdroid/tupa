import type { TupaClient } from '@tupa/sdk';
import { useEffect, useMemo, useState } from 'react';
import { capabilities, useClient } from './client';

export interface RateNeed {
  from: string;
  to: string;
  /** The first and the last day that a rate is needed for. */
  start: string;
  end: string;
}
interface Known {
  start: string;
  end: string;
  /** The hour of the question, because banks add the rate of today later in the day. */
  asked: number;
  days: Record<string, number>;
}
const place = 'tupa.rates';
const read = (): Record<string, Known> => {
  try {
    return JSON.parse(localStorage.getItem(place) ?? '{}') as Record<string, Known>;
  } catch {
    return {};
  }
};
const shift = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** What is not known yet, or was asked too long ago. */
const missingIn = (known: Record<string, Known>, needs: readonly RateNeed[], now: string) =>
  needs.flatMap((need) => {
    if (need.from === need.to) return [];
    const have = known[`${need.from}/${need.to}`];
    // Banks rest for some days, so begin before the first one. Nobody knows the days to come.
    const end = need.end < now ? need.end : now;
    const start = shift(need.start < end ? need.start : end, -8);
    const fresh = have && (have.end > end || Date.now() - have.asked < 6 * 3_600_000);
    return have && have.start <= start && have.end >= end && fresh ? [] : [{ ...need, start, end }];
  });
function keep(found: Record<string, Known>) {
  const next = { ...read(), ...found };
  try {
    localStorage.setItem(place, JSON.stringify(next));
  } catch {
    // Then they are read again the next time.
  }
  return next;
}
/** The rate of this day, or of the last day before it that has one. */
function rateIn(known: Record<string, Known>, from: string, to: string, day: string) {
  const days = Object.entries(known[`${from}/${to}`]?.days ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return (days.findLast(([other]) => other <= day) ?? days[0])?.[1];
}

/** The same rates for a page that asks once and is done. */
export async function ratesFor(client: TupaClient, needs: readonly RateNeed[]) {
  const missing = missingIn(read(), needs, new Date().toISOString().slice(0, 10));
  const known = missing.length ? keep(await load(client, missing)) : read();
  return (to: string) => (from: string, day: string) => rateIn(known, from, to, day);
}

/** Rates of banks for the days in question. What was read once also works without a connection. */
export function useRates(needs: readonly RateNeed[]) {
  const client = useClient();
  const [known, setKnown] = useState(read);
  const [busy, setBusy] = useState(false);
  const now = new Date().toISOString().slice(0, 10);
  const key = JSON.stringify(needs);
  useEffect(() => {
    if (!client) return;
    let current = true;
    const missing = missingIn(known, needs, now);
    if (!missing.length) return;
    setBusy(true);
    void load(client, missing).then((found) => {
      if (!current) return;
      setBusy(false);
      if (!Object.keys(found).length) return;
      setKnown(keep(found));
    });
    return () => {
      current = false;
    };
    // The key says everything that is needed. An answer does not ask again.
  }, [client, key, now]);
  return useMemo(
    () => ({
      busy,
      /** Without a person who is signed in, nothing is looked up. */
      able: !!client,
      rate: (from: string, to: string, day: string) => rateIn(known, from, to, day),
    }),
    [known, busy, client],
  );
}

async function load(client: TupaClient, needs: readonly RateNeed[]) {
  const found: Record<string, Known> = {};
  try {
    if (!(await capabilities(client)).rates) return found;
    await Promise.all(
      needs.map(async (need) => {
        const { days } = await client.rates(need);
        if (days.length)
          found[`${need.from}/${need.to}`] = {
            start: need.start,
            end: need.end,
            asked: Date.now(),
            days: Object.fromEntries(days.map(({ day, rate }) => [day, rate])),
          };
      }),
    );
  } catch {
    // The page works without them, and a person can type a rate.
  }
  return found;
}
