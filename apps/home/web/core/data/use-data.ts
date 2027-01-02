import { useAccount } from '@tupa/account/react';
import type { AssistantState } from '@tupa/schemas/assistant';
import type { Inventory, InventoryPage, InventoryQuery } from '@tupa/schemas/inventory';
import type { TupaClient } from '@tupa/sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  appendItems,
  asking,
  denied,
  forgetAnswers,
  loginOf,
  freshen,
  keep,
  searchKept,
  type List,
} from './answers';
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
let last: { login: symbol; user: string; overview: Overview } | undefined;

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
  const login = loginOf(account, user);
  const [shown, show] = useState(last?.user === user && last.login === login ? last : undefined);
  const overview = shown?.user === user && shown.login === login ? shown.overview : undefined;
  /** When this was so, in case the server cannot be asked. */
  const [keptAt, setKeptAt] = useState<number>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!account || !login) return;
    let generation = 0;
    const refresh = () => {
      const request = ++generation;
      const current = () => request === generation && loginOf(account, user) === login;
      asking(
        { user, key: 'overview', current },
        () => read(account.client),
        ({ value, at }) => {
          if (!current() || last?.login === login) return;
          show({ user, login, overview: overviewOf(value) });
          setKeptAt(at);
        },
      ).then(
        (answer) => {
          if (!current()) return;
          const next = overviewOf(answer);
          last = { user, login, overview: next };
          // The start page says how much there is.
          keep(user, 'inventory', next.inventory, current);
          show(last);
          setKeptAt(undefined);
          setFailed(false);
        },
        (error) => {
          if (!current()) return;
          if (denied(error)) {
            if (last?.login === login) last = undefined;
            show(undefined);
            setKeptAt(undefined);
          }
          setFailed(true);
        },
      );
    };
    refresh();
    // Coming back from an app, or from ending an access in the settings.
    const visible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', visible);
    addEventListener('online', refresh);
    return () => {
      ++generation;
      document.removeEventListener('visibilitychange', visible);
      removeEventListener('online', refresh);
    };
  }, [account, login, turn, user, version]);
  const retry = useCallback(() => setTurn((count) => count + 1), []);
  return { overview, keptAt, failed, retry };
}

export type { List } from './answers';

function ask(client: TupaClient, key: string, from?: NonNullable<InventoryPage['next']>) {
  const query = JSON.parse(key) as InventoryQuery | 'bin';
  const after = from ? { after: from } : {};
  return query === 'bin' ? client.bin(after) : client.inventoryRecords({ ...query, ...after });
}

/** Keeps the old list until the new one is here, so the page is never empty in between. */
export function useList(query: InventoryQuery | 'bin', version: number) {
  const { account, state } = useAccount();
  const user = state.status === 'signed-in' ? state.user.id : '';
  const login = loginOf(account, user);
  const [shown, setList] = useState<(List & { login: symbol }) | undefined>();
  const list = shown?.login === login ? shown : undefined;
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  const key = JSON.stringify(query);
  const loading = useRef(false);
  useEffect(() => {
    if (!account || !user || !login) return;
    let generation = 0;
    const refresh = () => {
      const request = ++generation;
      const current = () => request === generation && loginOf(account, user) === login;
      asking(
        { user, key, current },
        () => ask(account.client, key),
        ({ value }) =>
          current() &&
          setList((old) =>
            old?.login === login && old.key === key ? old : { login, key, ...value, next: null },
          ),
        (kept) => (key === '"bin"' ? undefined : searchKept(JSON.parse(key), kept)),
      ).then(
        (page) => {
          if (!current()) return;
          setFailed(false);
          setList((old) =>
            old?.login === login && old.key === key
              ? { login, ...freshen(old, page) }
              : { login, key, ...page },
          );
        },
        (error) => {
          if (!current()) return;
          if (denied(error)) setList(undefined);
          setFailed(true);
        },
      );
    };
    refresh();
    addEventListener('online', refresh);
    return () => {
      ++generation;
      removeEventListener('online', refresh);
    };
  }, [account, key, login, turn, user, version]);
  const more = useCallback(() => {
    if (
      !account ||
      loginOf(account, user) !== login ||
      !list?.next ||
      list.key !== key ||
      loading.current
    )
      return;
    loading.current = true;
    ask(account.client, key, list.next)
      .then(
        ({ items, next }) =>
          setList((now) =>
            now === list && loginOf(account, user) === login
              ? { ...now, items: appendItems(now.items, items), next }
              : now,
          ),
        (error) => {
          if (loginOf(account, user) !== login || !denied(error)) return;
          forgetAnswers(user);
          setList((now) => (now === list ? undefined : now));
        },
      )
      .finally(() => {
        loading.current = false;
      });
  }, [account, key, list, login, user]);
  // A failed refresh can keep the same results. A failed switch must not present the
  // previous view as the answer to the new question or hide the retry button.
  return {
    list: failed && list?.key !== key ? undefined : list,
    failed,
    more,
    retry: useCallback(() => setTurn((count) => count + 1), []),
  };
}
