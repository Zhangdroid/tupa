import type { CloudRecord } from '@tupa/schemas';
import { expect, test } from 'vite-plus/test';
import { appendItems, freshen, searchKept } from './answers';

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
