import { useAccount } from '@tupa/account/react';
import type { AssistantState } from '@tupa/schemas/assistant';
import type {
  Inventory,
  InventoryItem,
  InventoryPage,
  InventoryQuery,
} from '@tupa/schemas/inventory';
import type { TupaClient } from '@tupa/sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { asking, keep, searchKept } from './answers';
import { doorsOf, type Selections } from './readers';
import type { InstalledApp } from '@tupa/app-web/apps';

export interface Overview {
  inventory: Inventory;
  doors: ReturnType<typeof doorsOf>;
  assistant: AssistantState['settings'];
  apps: InstalledApp[];
}

/** What the server says, as it is kept for the next time without a connection. */
async function read(client: TupaClient) {
  // Who can open what must be right, so a failure there fails the page. The rest only adds to it.
  const [inventory, authorizations, assistant, apps] = await Promise.all([
    client.inventory(),
    client.authorizations(),
    client.assistant.state().then(
      ({ settings }) => settings,
      () => null,
    ),
    fetch('/apps.json').then(
      (response) => (response.ok ? (response.json() as Promise<InstalledApp[]>) : []),
      () => [],
    ),
  ]);
  const picked = authorizations.apps.some(({ grants }) =>
    grants.some((grant) => grant.kind === 'evidence' && 'selectionCount' in grant.access),
  );
  const selections: Selections = picked
    ? new Map(
        (await client.appGrants()).items.map((grant) => [
          grant.id,
          'sources' in grant ? grant.sources.map(({ recordId }) => recordId) : [],
        ]),
      )
    : new Map();
  return { inventory, authorizations, selections, assistant, apps };
}
const overviewOf = ({
  authorizations,
  selections,
  ...rest
}: Awaited<ReturnType<typeof read>>): Overview => ({
  ...rest,
  doors: doorsOf(authorizations, selections),
});

/** Kept for the next visit to this page, so it is there from the first frame. */
let last: { user: string; overview: Overview } | undefined;

/** Follows a number that changes often, at most once in this many milliseconds. */
export function useSteady(value: number, every: number) {
  const [steady, setSteady] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    if (value === steady) return;
    const timer = setTimeout(
      () => {
        last.current = Date.now();
        setSteady(value);
      },
      Math.max(0, last.current + every - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [every, steady, value]);
  return steady;
}

/** `version` is any number that changes when the server has something new. */
export function useOverview(user: string, version: number) {
  const { account } = useAccount();
  const [overview, setOverview] = useState(last?.user === user ? last.overview : undefined);
  /** When this was so, in case the server cannot be asked. */
  const [keptAt, setKeptAt] = useState<number>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!account) return;
    let current = true;
    const refresh = () => {
      asking(
        { user, key: 'overview' },
        () => read(account.client),
        ({ value, at }) => {
          if (!current || last?.user === user) return;
          setOverview(overviewOf(value));
          setKeptAt(at);
        },
      ).then(
        (answer) => {
          if (!current) return;
          const next = overviewOf(answer);
          last = { user, overview: next };
          // The start page says how much there is.
          keep(user, 'inventory', next.inventory);
          setOverview(next);
          setKeptAt(undefined);
          setFailed(false);
        },
        () => current && setFailed(true),
      );
    };
    refresh();
    // Coming back from an app, or from ending an access in the settings.
    const visible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', visible);
    addEventListener('online', refresh);
    return () => {
      current = false;
      document.removeEventListener('visibilitychange', visible);
      removeEventListener('online', refresh);
    };
  }, [account, turn, user, version]);
  const retry = useCallback(() => setTurn((count) => count + 1), []);
  return { overview, keptAt, failed, retry };
}

export interface List {
  /** The question that these items answer. */
  key: string;
  items: InventoryItem[];
  next: InventoryPage['next'];
  /** The words that were found instead of the typed ones. */
  meant?: string | undefined;
}

/** A new first page on top of what someone has scrolled through, so that they stay where they are. */
export function freshen(old: List, { items, next, meant }: InventoryPage): List {
  const last = items.at(-1);
  const at = last ? old.items.findIndex(({ record }) => record.id === last.record.id) : -1;
  if (at < 0 || !next) return { key: old.key, items, next, meant };
  const shown = new Set(items.map(({ record }) => record.id));
  const rest = old.items.slice(at + 1).filter(({ record }) => !shown.has(record.id));
  return { key: old.key, items: [...items, ...rest], next: rest.length ? old.next : next, meant };
}

function ask(client: TupaClient, key: string, from?: NonNullable<InventoryPage['next']>) {
  const query = JSON.parse(key) as InventoryQuery | 'bin';
  const after = from ? { after: from } : {};
  return query === 'bin' ? client.bin(after) : client.inventoryRecords({ ...query, ...after });
}

/** Keeps the old list until the new one is here, so the page is never empty in between. */
export function useList(query: InventoryQuery | 'bin', version: number) {
  const { account } = useAccount();
  const { state } = useAccount();
  const user = state.status === 'signed-in' ? state.user.id : '';
  const [list, setList] = useState<List>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  const key = JSON.stringify(query);
  const loading = useRef(false);
  useEffect(() => {
    if (!account) return;
    let current = true;
    const refresh = () => {
      asking(
        { user, key },
        () => ask(account.client, key),
        ({ value }) =>
          current && setList((old) => (old?.key === key ? old : { key, ...value, next: null })),
        (kept) => (key === '"bin"' ? undefined : searchKept(JSON.parse(key), kept)),
      ).then(
        (page) => {
          if (!current) return;
          setFailed(false);
          setList((old) => (old?.key === key ? freshen(old, page) : { key, ...page }));
        },
        () => current && setFailed(true),
      );
    };
    refresh();
    addEventListener('online', refresh);
    return () => {
      current = false;
      removeEventListener('online', refresh);
    };
  }, [account, key, turn, user, version]);
  const more = useCallback(() => {
    if (!account || !list?.next || list.key !== key || loading.current) return;
    loading.current = true;
    ask(account.client, key, list.next)
      .then(
        ({ items, next }) =>
          setList((now) =>
            now === list ? { ...now, items: [...now.items, ...items], next } : now,
          ),
        () => {},
      )
      .finally(() => {
        loading.current = false;
      });
  }, [account, key, list]);
  return { list, failed, more, retry: useCallback(() => setTurn((count) => count + 1), []) };
}
