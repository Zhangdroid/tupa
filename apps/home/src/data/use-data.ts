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
import { doorsOf, type Selections } from './readers';
import type { InstalledApp } from './words';

export interface Overview {
  inventory: Inventory;
  doors: ReturnType<typeof doorsOf>;
  assistant: AssistantState['settings'];
  apps: InstalledApp[];
}

async function read(client: TupaClient): Promise<Overview> {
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
  return { inventory, doors: doorsOf(authorizations, selections), assistant, apps };
}

/** Kept for the next visit to this page, so it is there from the first frame. */
let last: { user: string; overview: Overview } | undefined;

export function useOverview(user: string) {
  const { account } = useAccount();
  const [overview, setOverview] = useState(last?.user === user ? last.overview : undefined);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!account) return;
    let current = true;
    const refresh = () => {
      read(account.client).then(
        (next) => {
          if (!current) return;
          last = { user, overview: next };
          setOverview(next);
          setFailed(false);
        },
        () => current && setFailed(true),
      );
    };
    refresh();
    // Coming back from an app, or from ending an access in the settings.
    const visible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', visible);
    return () => {
      current = false;
      document.removeEventListener('visibilitychange', visible);
    };
  }, [account, turn, user]);
  return { overview, failed, retry: useCallback(() => setTurn((count) => count + 1), []) };
}

export interface List {
  /** The question that these items answer. */
  key: string;
  items: InventoryItem[];
  next: InventoryPage['next'];
}

/** Keeps the old list until the new one is here, so the page is never empty in between. */
export function useList(query: InventoryQuery | undefined) {
  const { account } = useAccount();
  const [list, setList] = useState<List>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  const key = query && JSON.stringify(query);
  const loading = useRef(false);
  useEffect(() => {
    if (!account || !key) return;
    let current = true;
    account.client.inventoryRecords(JSON.parse(key) as InventoryQuery).then(
      ({ items, next }) => {
        if (!current) return;
        setFailed(false);
        setList({ key, items, next });
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [account, key, turn]);
  const more = useCallback(() => {
    if (!account || !list?.next || list.key !== key || loading.current) return;
    loading.current = true;
    account.client
      .inventoryRecords({ ...(JSON.parse(key) as InventoryQuery), after: list.next })
      .then(
        ({ items, next }) =>
          setList((now) => (now === list ? { key, items: [...now.items, ...items], next } : now)),
        () => {},
      )
      .finally(() => {
        loading.current = false;
      });
  }, [account, key, list]);
  return { list, failed, more, retry: useCallback(() => setTurn((count) => count + 1), []) };
}
