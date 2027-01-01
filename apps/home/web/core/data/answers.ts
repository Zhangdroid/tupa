import type { Account } from '@tupa/account';
import type { InventoryItem, InventoryPage, InventoryQuery } from '@tupa/schemas/inventory';
import { CloudError } from '@tupa/sdk';
import { core } from '@tupa/sdk/core';
import { titleOf } from './facts';

// When another tab changes accounts the credentials can arrive before the profile.
// A remembered offline login still has no zone in its credentials.
export function loginOf(account: Pick<Account, 'state' | 'client'> | null, user: string) {
  if (!account || account.state.status !== 'signed-in' || account.state.user.id !== user) return;
  const { zoneId } = account.client.credentials;
  if (zoneId && zoneId !== account.state.user.zoneId) return;
  return account.client.sessionKey;
}

const locationOf = ({ record }: InventoryItem) => record.zoneId + '.' + record.id;

export function appendItems(previous: InventoryItem[], incoming: InventoryItem[]) {
  const seen = new Set(previous.map(locationOf));
  const all = [...previous];
  for (const item of incoming) {
    const key = locationOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(item);
  }
  return all;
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
  const at = last ? old.items.findIndex((item) => locationOf(item) === locationOf(last)) : -1;
  if (at < 0 || !next) return { key: old.key, items, next, meant };
  const merged = appendItems(items, old.items.slice(at + 1));
  return {
    key: old.key,
    items: merged,
    next: merged.length > items.length ? old.next : next,
    meant,
  };
}

/** An answer of the server, and when it came. */
export interface Kept<T> {
  value: T;
  at: number;
}
interface Row extends Kept<unknown> {
  key: string;
}
/** So many questions stay answered. The one that was asked longest ago makes room. */
const most = 60;
/** Longer than this without an answer, and what was kept shows until it comes. */
const patience = 4000;

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? Error('storage_unavailable'));
  });

/** The name is known to `packages/web/account`, which erases it when the person signs out. */
async function rows<T>(
  user: string,
  mode: IDBTransactionMode,
  use: (rows: IDBObjectStore) => Promise<T>,
) {
  const request = indexedDB.open(`tupa.answers.${user}`, 1);
  request.onupgradeneeded = () =>
    request.result.createObjectStore('answers', { keyPath: 'key' }).createIndex('at', 'at');
  const db = await answer(request);
  try {
    return await use(db.transaction('answers', mode).objectStore('answers'));
  } finally {
    // It closes once the work is done, so that signing out can erase it.
    db.close();
  }
}

/** A private window may refuse to keep anything. The answer is here all the same. */
export function keep(user: string, key: string, value: unknown, current: () => boolean) {
  if (!current()) return;
  rows(user, 'readwrite', async (store) => {
    if (!current()) return;
    await answer(store.put({ key, value, at: Date.now() } satisfies Row));
    const old = await answer(store.index('at').getAllKeys());
    for (const one of old.slice(0, -most)) await answer(store.delete(one));
  }).catch(() => {});
}

const policy = (current: boolean, status: number) =>
  (['discard', 'cached', 'fresh', 'forget'] as const)[core().tupa_answer(Number(current), status)];

function statusOf(error: unknown) {
  if (error instanceof CloudError) return error.status;
  // A rejected fetch has no response. A changed account or a decoding failure does.
  return error instanceof TypeError ? 0 : -1;
}

export const denied = (error: unknown) => policy(true, statusOf(error)) === 'forget';

/** Other answers can include the same record, including offline word searches. */
export function forgetAnswers(user: string) {
  try {
    globalThis.indexedDB?.deleteDatabase('tupa.answers.' + user);
  } catch {
    // A private window may have disabled storage. Preserve the original refusal.
  }
}

/**
 * Asks the server and keeps what it says, for the next time without a connection. Then, or while the
 * server takes long, `onKept` gets the last answer. A server that refuses has answered.
 */
export async function asking<T>(
  { user, key, current }: { user: string; key: string; current: () => boolean },
  ask: () => Promise<T>,
  onKept: (kept: Kept<T>) => void,
  instead?: (rows: readonly Kept<unknown>[]) => Kept<T> | undefined,
): Promise<T> {
  if (!current()) throw Error('session_changed');
  let settled = false;
  let lookup: Promise<void> | undefined;
  const find = async () => {
    if (!current()) return;
    const found = await rows(user, 'readonly', async (store) => {
      const row = (await answer(store.get(key))) as Kept<T> | undefined;
      return row ?? instead?.((await answer(store.getAll())) as Row[]);
    }).catch(() => undefined);
    if (found && !settled && policy(current(), 0) === 'cached') onKept(found);
  };
  const cached = () => (lookup ??= find());
  const timer = setTimeout(() => void cached(), patience);
  try {
    const value = await ask();
    if (policy(current(), 200) !== 'fresh') throw Error('session_changed');
    keep(user, key, value, current);
    return value;
  } catch (error) {
    const decision = policy(current(), statusOf(error));
    if (decision === 'cached') await cached();
    if (decision === 'forget') forgetAnswers(user);
    throw error;
  } finally {
    settled = true;
    clearTimeout(timer);
  }
}

/**
 * Without a connection, words are looked for in what was shown before. That is a part of everything,
 * so nothing found there means nothing, and the page says that it could not ask.
 */
export function searchKept(
  { q, types, within, shared, by, duplicates }: InventoryQuery,
  kept: readonly Kept<unknown>[],
): Kept<InventoryPage> | undefined {
  if (!q || within || shared || duplicates || by === 'size') return;
  const words = q.normalize('NFKC').toLowerCase().split(/\s+/);
  const has = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const found = new Map<string, InventoryItem>();
  let at = 0;
  for (const { value, at: time } of kept) {
    const { items } = value as Partial<InventoryPage>;
    for (const item of items ?? []) {
      const { record } = item;
      if (record.deleted || (types && !types.includes(record.type))) continue;
      if (!has(JSON.stringify(record.payload))) continue;
      found.set(locationOf(item), item);
      at = Math.max(at, time);
    }
  }
  if (!found.size) return;
  const isNamed = ({ record }: InventoryItem) => Number(has(titleOf(record) ?? ''));
  const items = [...found.values()].sort(
    (a, b) => isNamed(b) - isNamed(a) || b.occurred.localeCompare(a.occurred),
  );
  return { value: { items, next: null }, at };
}
