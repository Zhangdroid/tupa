import type { CloudRecord } from '@tupa/schemas';
import { CloudError, TupaClient } from '@tupa/sdk';
import { expect, test, vi } from 'vite-plus/test';
import { appendItems, asking, freshen, loginOf, searchKept } from './answers';

const item = (title: string, content: string, day: string, more: Partial<CloudRecord> = {}) => ({
  record: { id: title, type: 'tupa.note', payload: { title, content }, ...more } as CloudRecord,
  occurred: `${day}T00:00:00.000Z`,
  bytes: null,
  thumbnail: false,
});
const kept = [
  { at: 1, value: { zones: [] } },
  {
    at: 5,
    value: {
      items: [
        item('Packing', 'Passport, tickets', '2026-03-01'),
        item('Passport', 'In the drawer', '2026-01-01'),
        item('Old passport', '', '2026-02-01', { deleted: true }),
      ],
      next: null,
    },
  },
  { at: 9, value: { items: [item('Passport', 'In the drawer', '2026-01-01')], next: null } },
];
const names = (query: Parameters<typeof searchKept>[0]) =>
  searchKept(query, kept)?.value.items.map(({ record }) => record.payload.title);

test('without a connection, words are found in what was shown before, names first', () => {
  expect(names({ q: 'passport' })).toEqual(['Passport', 'Packing']);
  expect(names({ q: 'PASSPORT tickets' })).toEqual(['Packing']);
  expect(searchKept({ q: 'passport' }, kept)?.at).toBe(9);
});

test('what cannot be known without the server is not answered', () => {
  expect(names({ q: 'umbrella' })).toBeUndefined();
  expect(names({ q: 'passport', shared: true })).toBeUndefined();
  expect(names({ q: 'passport', types: ['tupa.photo'] })).toBeUndefined();
  expect(names({})).toBeUndefined();
});

test('a repeated ID in another zone survives search, refresh and overlapping pages', () => {
  const home = item('Ticket', '', '2026-01-02', { zoneId: 'home' });
  const away = item('Ticket', '', '2026-01-02', { zoneId: 'trip' });
  const extra = item('Other', '', '2026-01-01', { zoneId: 'trip' });
  const rows = [{ at: 1, value: { items: [home, away, home] } }];
  expect(searchKept({ q: 'ticket' }, rows)?.value.items).toEqual([home, away]);
  const next = { id: 'Ticket', zoneId: 'home', occurred: home.occurred };
  const old = { key: 'q', items: [home, away, extra], next: null };
  expect(freshen(old, { items: [home], next }).items).toEqual([home, away, extra]);
  expect(freshen(old, { items: [away], next }).items).toEqual([away, extra]);
  expect(appendItems([home], [home, away, away])).toEqual([home, away]);
});

test('offline search cannot infer duplicates from incomplete or differently scoped pages', () => {
  expect(names({ q: 'passport', duplicates: 'records' })).toBeUndefined();
  expect(names({ q: 'passport', duplicates: 'zones' })).toBeUndefined();
});

test('a remembered user can load offline until another zone takes the session', () => {
  const client = new TupaClient('https://home.example.test');
  const user = { id: 'one', zoneId: 'home', name: '', email: '' };
  const state = { status: 'signed-in' as const, user, offline: true };
  const account = { state, client };
  expect(loginOf(account, user.id)).toBe(client.sessionKey);
  expect(loginOf(account, 'two')).toBeUndefined();
  client.credentials = { zoneId: 'away', accessToken: 'new' };
  expect(loginOf(account, user.id)).toBeUndefined();
  expect(loginOf({ client, state: { status: 'signed-out' } }, user.id)).toBeUndefined();
});

test('a late response cannot repopulate the cache after a login change', async () => {
  const open = vi.fn();
  const onKept = vi.fn();
  const request = Promise.withResolvers<string>();
  let active = true;
  vi.stubGlobal('indexedDB', { open });
  try {
    const result = asking(
      { user: 'one', key: 'words', current: () => active },
      () => request.promise,
      onKept,
    );
    active = false;
    request.resolve('private');
    await expect(result).rejects.toThrow('session_changed');
    expect(open).not.toHaveBeenCalled();
    expect(onKept).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('signing out while the database opens cancels a pending write', async () => {
  const put = vi.fn();
  const transaction = () => ({ objectStore: () => ({ put }) });
  const opening = { result: { transaction, close: vi.fn() }, onsuccess: () => {} };
  vi.stubGlobal('indexedDB', { open: () => opening });
  let active = true;
  try {
    await asking(
      { user: 'one', key: 'words', current: () => active },
      async () => 'private',
      vi.fn(),
    );
    active = false;
    opening.onsuccess();
    await Promise.resolve();
    await Promise.resolve();
    expect(opening.result.close).toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test.each([403, 503, 0])(
  'a delayed offline lookup respects the final response (%i)',
  async (status) => {
    const onKept = vi.fn();
    const request = Promise.withResolvers<string>();
    const get = { result: { value: 'private', at: 1 }, onsuccess: () => {} };
    const transaction = () => ({ objectStore: () => ({ get: () => get }) });
    const opening = { result: { transaction, close: () => {} }, onsuccess: () => {} };
    const erase = vi.fn();
    vi.useFakeTimers();
    vi.stubGlobal('indexedDB', { open: () => opening, deleteDatabase: erase });
    let active = true;
    try {
      const result = asking(
        { user: 'one', key: 'words', current: () => active },
        () => request.promise,
        onKept,
      );
      await vi.advanceTimersByTimeAsync(4000);
      opening.onsuccess();
      await Promise.resolve();
      if (status === 0) active = false;
      const error = status ? new CloudError(status, 'failure') : new TypeError('offline');
      const rejected = expect(result).rejects.toBe(error);
      request.reject(error);
      if (status !== 503) await rejected;
      get.onsuccess();
      await rejected;
      await vi.advanceTimersByTimeAsync(0);
      expect(onKept).toHaveBeenCalledTimes(status === 503 ? 1 : 0);
      expect(erase).toHaveBeenCalledTimes(status === 403 ? 1 : 0);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  },
);
