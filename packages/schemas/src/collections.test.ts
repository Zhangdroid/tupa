import { expect, test } from 'vite-plus/test';
import type { CloudRecord, Payload } from './index';
import { collectionMembership, collectionPayload, collectionSnapshot } from './collections';

const uuid = (n: number) => '0195da02-8dc0-7fab-8691-' + String(n).padStart(12, '0');
const zone = uuid(0);
const record = (n: number, type: string, payload: Payload): CloudRecord => ({
  id: uuid(n),
  zoneId: zone,
  type,
  payload,
  createdAt: '2026-01-01T00:00:00Z',
  schemaVersion: 1,
  updatedAt: '1767225600000-000000-' + zone,
  updatedBy: zone,
  deleted: false,
  clocks: {},
});
const group = record(
  1,
  'tupa.collection',
  collectionPayload('Reading', { tags: ['idea', ' idea '], position: 0 }),
);
const other = record(2, 'tupa.collection', collectionPayload('Travel', { favorite: true }));
const book = record(3, 'tupa.book', { title: 'Notebook' });
const note = record(4, 'tupa.note', { title: 'Trip', content: 'privateMarker' });
const place = record(5, 'tupa.place', { name: 'Lake' });
const membership = collectionMembership(group, book, { position: 1, tags: ['reading'] });
const link = record(6, membership.type, membership.payload);

test('one snapshot deterministically orders local favorites and ties without changing source records', () => {
  const rows = [
    group,
    other,
    book,
    note,
    place,
    link,
    record(
      7,
      'tupa.relation',
      collectionMembership(group, place, { position: 20, favorite: true }).payload,
    ),
    record(8, 'tupa.relation', collectionMembership(group, note, { position: 1 }).payload),
    record(
      9,
      'tupa.relation',
      collectionMembership(other, book, { favorite: true, tags: ['trip'] }).payload,
    ),
    record(10, 'tupa.relation', { ...membership.payload, kind: 'custom.member' }),
    record(11, 'tupa.relation', { ...membership.payload, tags: ['second'] }),
  ];
  const before = structuredClone(rows);
  const view = collectionSnapshot(zone, rows);
  expect(view).toEqual(collectionSnapshot(zone, [...rows].reverse()));
  expect(view.map((g) => g.label)).toEqual(['Travel', 'Reading']);
  expect(view[1]?.tags).toEqual(['idea']);
  expect(view[1]?.members.map((m) => m.label)).toEqual(['Lake', 'Notebook', 'Trip']);
  expect(view[0]?.members[0]).toMatchObject({ favorite: true, tags: ['trip'] });
  expect(view[1]?.members[1]).toMatchObject({
    favorite: false,
    tags: ['reading'],
    additionalRelationIds: [uuid(11)],
  });
  expect(JSON.stringify(view)).not.toContain('privateMarker');
  expect(rows).toEqual(before);
});

test('tombstones and missing or foreign endpoints never materialize a local member', () => {
  for (const records of [
    [group, book, { ...link, deleted: true }],
    [group, link, { ...book, deleted: true }],
    [group, link],
    [group, link, { ...book, zoneId: uuid(20) }],
    [group, link, { ...book, type: 'tupa.collection' }],
  ])
    expect(collectionSnapshot(zone, records)[0]?.members).toEqual([]);
  expect(collectionSnapshot(zone, [{ ...group, deleted: true }, book, link])).toEqual([]);
  expect(collectionSnapshot(zone, [group, book, link])[0]?.members).toHaveLength(1);
  expect(() => collectionSnapshot(zone, [group, book, book, link])).toThrow(
    'ambiguous_collection_snapshot',
  );
  for (const endpoint of [other, { ...book, zoneId: uuid(9) }, { ...book, deleted: true }, group])
    expect(() => collectionMembership(group, endpoint)).toThrow('invalid_collection_member');
  expect(() => collectionPayload('   ')).toThrow();
});
