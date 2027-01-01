import { homeCurrency, preferences } from '@tupa/account/preferences';
import { useAccount, usePreferences } from '@tupa/account/react';
import { formatMoney } from '@tupa/app-web/money';
import { weekStart } from '@tupa/controls';
import type { AppStanding, Now, Standing } from '@tupa/app-web/standing';
import { today } from '@tupa/app-web/time';
import { ratesFor } from '@tupa/app-web/world/rates';
import type { CloudRecord } from '@tupa/schemas';
import { numberFormat } from '@tupa/schemas/formats';
import type { Inventory } from '@tupa/schemas/inventory';
import type { TupaClient } from '@tupa/sdk';
import { useEffect, useState } from 'react';
import type { Words } from './data/words';
import type { Messages } from './messages/en';

/** Every app that has something to say about today. Only those on this server are fetched. */
const modules = import.meta.glob<AppStanding>('../../../*/web/core/standing.ts', {
  import: 'standing',
});
export type Standings = Readonly<Record<string, Standing | undefined>>;

/** Above this the page would wait for a line that is a courtesy. The app then says what it is for. */
const most = 1000;

/** Reads the records that these apps need, each once. */
async function recordsFor(
  client: TupaClient,
  { zones }: Inventory,
  all: readonly AppStanding[],
): Promise<Pick<Now, 'zones'> & { records: CloudRecord[] }> {
  const personal = zones.find((zone) => zone.personal);
  const types = [...new Set(all.flatMap(({ types }) => types))];
  const trips = [...new Set(all.flatMap(({ trips = [] }) => trips))];
  const own = async () => {
    const found: CloudRecord[] = [];
    if (!personal || !types.length) return found;
    const query = {
      view: 'entries' as const,
      within: [{ zoneId: personal.id, types }],
      limit: 100,
    };
    let after;
    do {
      const page = await client.inventoryRecords({ ...query, ...(after && { after }) });
      found.push(...page.items.map(({ record }) => record));
      after = page.next;
    } while (after);
    return found;
  };
  let joined: Now['zones'] = {};
  const inTrips = async (type: string) => {
    const found: CloudRecord[] = [];
    let after: string | null | undefined;
    do {
      const page = await client.ownedRecords(type, { shared: true, ...(after && { after }) });
      found.push(...page.items);
      joined = { ...joined, ...page.zones };
      after = page.next;
    } while (after && found.length < most);
    return found;
  };
  const found = (await Promise.all([own(), ...trips.map(inTrips)])).flat();
  // A task of the personal zone comes with both.
  const records = [...new Map(found.map((record) => [record.id, record])).values()];
  return { records, zones: joined };
}

async function read(
  client: TupaClient,
  user: Now['user'],
  inventory: Inventory,
  paths: readonly string[],
  chosen: string | undefined,
  region: string,
): Promise<Standings> {
  const personal = inventory.zones.find((zone) => zone.personal);
  const count = (type: string) => personal?.types.find((one) => one.type === type)?.count ?? 0;
  const loaded = await Promise.all(
    paths.map(async (path) => {
      const app = await modules[`../../../${path}/web/core/standing.ts`]?.();
      const size = app?.types.reduce((sum, type) => sum + count(type), 0) ?? 0;
      return app && size <= most ? ([path, app] as const) : undefined;
    }),
  );
  const apps = loaded.filter((one) => one !== undefined);
  const { records, zones } = await recordsFor(
    client,
    inventory,
    apps.map(([, app]) => app),
  );
  const at = new Date();
  const now: Now = {
    ...{ day: today(undefined, at), clock: at.toTimeString().slice(0, 5), user, zones, count },
    weekStart: weekStart(region),
    currency: { chosen, usual: homeCurrency(preferences.values) },
    ratesFor: (needs) => ratesFor(client, needs),
  };
  const said = await Promise.all(
    apps.map(async ([path, { types, trips, read }]) => {
      // Each gets what it asked for and nothing else, as in the app itself.
      const own = records.filter(
        ({ type, zoneId }) =>
          (zoneId === personal?.id && types.includes(type)) || trips?.includes(type),
      );
      try {
        return [path, await read(own, now)] as const;
      } catch {
        // A record that one app cannot read takes nothing from the others.
        return [path, undefined] as const;
      }
    }),
  );
  return Object.fromEntries(said);
}

/** Kept for the next visit, so the cards say it from the first frame. */
let last: { user: string; standings: Standings } | undefined;

/** `undefined` until it is known. Without an answer every app says nothing. */
export function useStandings(
  { id, name }: Now['user'],
  inventory: Inventory | null | undefined,
  apps: readonly { path: string }[] | null,
  region: string,
) {
  const { account } = useAccount();
  const { currency } = usePreferences();
  const [standings, setStandings] = useState(last?.user === id ? last.standings : undefined);
  useEffect(() => {
    if (inventory === null) return setStandings((known) => known ?? {});
    if (!account || !inventory || !apps) return;
    let current = true;
    const paths = apps.map(({ path }) => path);
    read(account.client, { id, name }, inventory, paths, currency, region).then(
      (value) => {
        last = { user: id, standings: value };
        if (current) setStandings(value);
      },
      () => current && setStandings((known) => known ?? {}),
    );
    return () => {
      current = false;
    };
  }, [account, id, name, inventory, apps, currency, region]);
  return standings;
}

/** First what matters, then the rest. */
export function wordsFor(
  one: Standing,
  how: { text: Messages['standing']; words: Words; language: string; region: string },
): readonly [string, string | undefined] {
  const { text, words, language, region } = how;
  const inDays = (days: number) =>
    new Intl.RelativeTimeFormat(region, { numeric: 'auto' }).format(days, 'day');
  switch (one.say) {
    case 'open':
      return [text.open(one.count), one.late ? text.late(one.late) : undefined];
    case 'allDone':
      return [text.allDone, undefined];
    case 'habits':
      return [
        one.left ? text.left(one.left) : text.allDone,
        one.of ? text.kept(one.done ?? 0, one.of) : undefined,
      ];
    case 'spent':
      return [formatMoney(one.minor, one.currency, region), text.spent];
    case 'day': {
      const names = new Intl.ListFormat(language, { type: 'conjunction' }).format(one.names);
      const day = one.title ?? (one.years ? text.turns(names, one.years) : text.birthday(names));
      return [day, inDays(one.left)];
    }
    case 'written':
      return [one.title, words.ago(one.at)];
    case 'pictures':
      return [text.pictures(numberFormat(region, {}).format(one.count)), undefined];
    case 'reading':
      return [
        one.title,
        one.share
          ? text.read(
              numberFormat(region, { style: 'percent' }).format(
                Math.max(0.01, Math.floor(one.share * 100) / 100),
              ),
            )
          : text.begin,
      ];
    case 'toRead':
      return [one.title, text.minutes(one.minutes)];
  }
}
