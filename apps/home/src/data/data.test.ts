import type { Authorizations } from '@tupa/schemas/authorizations';
import type { CloudRecord } from '@tupa/schemas';
import type { InventoryZone } from '@tupa/schemas/inventory';
import { describe, expect, it } from 'vite-plus/test';
import { inOrder } from './bin';
import { sniff } from '@tupa/app-web/uploads/sniff';
import { factsOf, readable, titleOf, withCharset } from './facts';
import { keepKinds, kindsIn, thingsIn } from './kinds';
import {
  appScopes,
  doorsOf,
  openKinds,
  openThings,
  reachOf,
  readersOnce,
  readersOf,
  readersOfNew,
} from './readers';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const zone = (n: number, types: Record<string, number>, more: Partial<InventoryZone> = {}) =>
  ({
    id: id(n),
    name: n === 1 ? 'Personal' : 'Trip',
    personal: n === 1,
    header:
      n === 1
        ? null
        : {
            id: id(n * 100),
            zoneId: id(n),
            type: 'tupa.trip',
            schemaVersion: 1,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: `1767225600000-000000-${id(3)}`,
            updatedBy: 'test',
            clocks: {},
            deleted: false,
            payload: { title: 'Lisbon' },
          },
    types: Object.entries(types).map(([type, count]) => ({ type, count })),
    files: 0,
    bytes: 0,
    changedAt: null,
    people: [],
    ...more,
  }) satisfies InventoryZone;

const personal = zone(1, { 'tupa.note': 3, 'tupa.photo': 2, 'app.herbs.item': 4, 'x.odd': 1 });
const trip = zone(2, { 'tupa.trip': 1, 'tupa.event': 9, 'tupa.relation': 9 });
const soon = Date.now() + 86_400_000;

type Grant = Authorizations['apps'][number]['grants'][number];
const app = (grant: Partial<Extract<Grant, { kind: 'app' }>>): Grant => ({
  kind: 'app',
  id: id(9),
  expiresAt: soon,
  zoneId: id(1),
  types: [],
  assetTypes: undefined,
  access: [],
  allowMemory: false,
  allowMcp: true,
  ...grant,
});
const granted = (...grants: Grant[]) =>
  doorsOf({ personalTokens: [], apps: [{ appId: 'ai-client.com.chatgpt', grants }] });
const chatgpt = { clientName: 'ChatGPT', redirectHost: 'chatgpt.com' };

describe('kinds', () => {
  it('puts every record somewhere, also of an app it does not know', () => {
    const kinds = kindsIn([personal, trip]);
    expect(kinds.map(({ id, count }) => [id, count])).toEqual([
      ['photos', 2],
      ['trips', 1],
      ['notes', 3],
      ['plans', 9],
      ['app:app.herbs', 4],
      ['app:x.odd', 1],
    ]);
  });
  it('keeps the window of a kind that ran out', () => {
    const before = kindsIn([personal, trip]);
    const now = before.filter(({ id }) => id !== 'photos');
    expect(keepKinds(now, before).map(({ id, count }) => [id, count])[0]).toEqual(['photos', 0]);
    expect(keepKinds(before, now)).toBe(before);
  });
  it('adds up: all together is the sum of the kinds, without the links between things', () => {
    const sum = kindsIn([personal, trip]).reduce((sum, { count }) => sum + count, 0);
    expect([personal, trip].map(thingsIn)).toEqual([10, 10]);
    expect(sum).toBe(20);
  });
  it('has one kind for books, also for the lists of the app Books', () => {
    const [kind, ...others] = kindsIn([zone(1, { 'tupa.book': 3, 'app.books.list': 1 })]);
    expect(kind).toMatchObject({ id: 'books', icon: 'books', count: 4 });
    expect(others).toEqual([]);
  });
});

describe('who can open it', () => {
  it('is nobody without a grant', () => {
    expect(readersOf(personal, [])).toEqual([]);
    expect(openThings([personal, trip], []).count).toBe(0);
  });
  it('keeps an app to the types it was given', () => {
    const doors = granted(
      app({ access: [{ type: 'tupa.note', mode: 'read' }], connection: chatgpt }),
    );
    expect(readersOf(personal, doors, { id: id(50), type: 'tupa.note' })).toMatchObject([
      { kind: 'app', name: 'ChatGPT', can: 'view' },
    ]);
    expect(readersOf(personal, doors, { id: id(51), type: 'tupa.photo' })).toEqual([]);
    expect(readersOf(trip, doors)).toEqual([]);
    // The first note is open too, although there was none before.
    expect(readersOfNew([{ ...personal, types: [] }], doors, ['tupa.note'])).toMatchObject(
      readersOf(personal, doors, { id: '', type: 'tupa.note' }),
    );
    expect(readersOfNew([personal], doors, ['tupa.photo'])).toEqual([]);
    expect(openThings([personal, trip], doors).count).toBe(3);
    expect(appScopes([personal, trip], doors, 'things')).toEqual([
      { zoneId: id(1), types: ['tupa.note'] },
    ]);
    const { total, kinds } = openKinds([personal, trip], doors, 'apps');
    expect(total).toBe(3);
    expect([...kinds]).toEqual([['notes', 3]]);
    expect(openKinds([personal, trip], doors, 'people').total).toBe(0);
  });
  it('lets the tools of Trip into every trip, and nothing personal', () => {
    const doors = granted(app({ apps: [{ app: 'trip', mode: 'write' }], connection: chatgpt }));
    expect(readersOf(trip, doors, { id: id(60), type: 'tupa.event' })).toMatchObject([
      { can: 'edit' },
    ]);
    expect(readersOf(personal, doors)).toEqual([]);
    expect(openThings([personal, trip], doors).count).toBe(10);
  });
  it('says how many things each of them can open, most first', () => {
    const doors = granted(app({ access: [{ type: 'tupa.note', mode: 'read' }] }));
    const ana = { id: id(70), name: 'Ana', role: 'view', via: 'member', state: 'active' } as const;
    const shared = zone(
      2,
      { 'tupa.trip': 1, 'tupa.event': 9 },
      {
        people: [{ ...ana, expiresAt: null }],
      },
    );
    expect(
      reachOf([personal, shared], doors).map(({ reader, count }) => [reader.kind, count]),
    ).toEqual([
      ['person', 10],
      ['app', 3],
    ]);
    expect(reachOf([personal, trip], [])).toEqual([]);
    const [person, assistant] = reachOf([personal, shared], doors);
    expect(person).toMatchObject({ ids: [], places: [{ id: shared.id }] });
    expect(assistant).toMatchObject({ ids: [doors[0]!.id], places: [] });
  });
  it('shows the most that one app can do, and hides an end that is a lifetime away', () => {
    const doors = granted(
      app({ access: [{ type: 'tupa.note', fields: ['title'] }] }),
      app({ access: [{ type: 'tupa.note', mode: 'write' }], expiresAt: soon * 3 }),
    );
    const [reader, ...others] = readersOf(personal, doors, { id: id(50), type: 'tupa.note' });
    expect(others).toEqual([]);
    expect(reader).toEqual({
      id: 'ai-client.com.chatgpt',
      kind: 'app',
      name: 'ai-client.com.chatgpt',
      can: 'edit',
    });
  });
  it('knows a grant for one record', () => {
    const doors = granted({
      kind: 'proposal',
      id: id(8),
      expiresAt: soon,
      zoneId: id(1),
      recordId: id(50),
      type: 'tupa.note',
      fields: ['title'],
    });
    expect(readersOf(personal, doors, { id: id(50), type: 'tupa.note' })).toMatchObject([
      { can: 'suggest', fields: ['title'] },
    ]);
    expect(readersOf(personal, doors, { id: id(51), type: 'tupa.note' })).toEqual([]);
    expect(openThings([personal], doors).count).toBe(1);
    const { total, kinds } = openKinds([personal, trip], doors, 'apps');
    expect(total).toBe(1);
    expect([...kinds]).toEqual([['notes', 1]]);
  });
  it('says that a token for the account opens everything', () => {
    const doors = doorsOf({
      apps: [],
      personalTokens: [{ id: id(7), scope: 'read', zoneId: null, expiresAt: soon }],
    });
    expect(openThings([personal, trip], doors).count).toBe(20);
    expect(appScopes([personal, trip], doors, 'things')).toEqual([{}]);
  });
  it('names people, and says when an invitation still waits', () => {
    const shared = {
      ...trip,
      people: [
        {
          id: id(70),
          via: 'guest' as const,
          name: 'Mia',
          role: 'edit' as const,
          state: 'pending' as const,
          expiresAt: soon,
        },
      ],
    };
    expect(readersOf(shared, [])).toMatchObject([{ name: 'Mia', can: 'edit', waiting: true }]);
    // They open nothing until then, but whoever looks for them finds them.
    expect(openThings([personal, shared], [])).toEqual({ count: 0, readers: [] });
    expect(reachOf([personal, shared], [])).toMatchObject([
      { reader: { waiting: true }, places: [{ id: shared.id }] },
    ]);
    // A trip in the bin has no first record, and nobody opens it there.
    expect(reachOf([personal, { ...shared, header: null, types: [] }], [])).toEqual([]);
  });
  it('knows who opens a thing once it has another kind, or is back from the bin', () => {
    const doors = granted(
      app({ access: [{ type: 'tupa.document', mode: 'read' }], connection: chatgpt }),
      app({ apps: [{ app: 'trip', mode: 'write' }], connection: chatgpt }),
    );
    const as = (type: string) => readersOnce(personal, doors, { id: id(50), type });
    expect(as('tupa.photo')).toEqual([]);
    expect(as('tupa.document')).toMatchObject([{ name: 'ChatGPT' }]);
    const gone = { ...trip, header: null, types: [] };
    expect(readersOnce(gone, doors, { id: id(51), type: 'tupa.trip' })).toMatchObject([
      { name: 'ChatGPT', can: 'edit' },
    ]);
  });
  it('tells a link apart from the people who came through it', () => {
    const [link, mia] = readersOf(
      {
        ...trip,
        people: [
          { id: id(71), via: 'link', name: 'Lisbon', role: 'edit', state: 'link', expiresAt: soon },
          {
            id: id(72),
            via: 'member',
            name: 'Mia',
            role: 'view',
            state: 'active',
            expiresAt: null,
          },
        ],
      },
      [],
    );
    expect(link).toMatchObject({ kind: 'link', until: soon });
    expect(link?.name).toBeUndefined();
    expect(mia).toEqual({ id: id(72), via: 'member', kind: 'person', name: 'Mia', can: 'view' });
  });
});

describe('reading any record', () => {
  it('finds the words and leaves out what only machines need', () => {
    const facts = factsOf({
      title: 'Flight',
      itineraryV1: { place: 'Gate 4', people: [id(1)], tags: ['window', 'late'] },
      assetId: 'a'.repeat(64),
      stops: [{ city: 'Lisbon' }, { city: 'Porto' }],
      done: false,
      empty: '',
    });
    expect(facts).toEqual([
      { path: ['title'], value: 'Flight' },
      { path: ['itineraryV1', 'place'], value: 'Gate 4' },
      { path: ['itineraryV1', 'tags'], value: 'window, late' },
      { path: ['stops', 'city'], value: 'Lisbon' },
      { path: ['stops', 'city'], value: 'Porto' },
      { path: ['done'], value: false },
    ]);
  });
  it('says a fact once, however often an app stores it', () => {
    const names = factsOf({
      place: { name: 'Kyoto', timeZone: 'Asia/Tokyo' },
      timeZone: 'Asia/Tokyo',
      shares: [{ minor: 620 }, { minor: 620 }],
    }).map(({ path }) => path.at(-1));
    expect(names).toEqual(['place', 'timeZone', 'minor', 'minor']);
  });
  it('says a trip in few lines: its places by name, and not who took the picture', () => {
    const place = (name: string) => ({
      name,
      country: 'JP',
      currency: 'JPY',
      timeZone: 'Asia/Tokyo',
    });
    const facts = factsOf({
      photo: { url: 'https://example.org/1.jpg', author: 'Ana', source: 'x' },
      destinations: [place('Kyoto'), place('Nara')],
    });
    expect(facts).toEqual([{ path: ['destinations'], value: 'Kyoto, Nara' }]);
  });
  it('names the only place of a trip once, and every place of a longer one', () => {
    const known = { name: 'Kyoto', country: 'JP', timeZone: 'Asia/Tokyo' };
    const only = [{ path: ['destination'], value: 'Kyoto, Japan' }];
    expect(factsOf({ destination: 'Kyoto, Japan', destinations: [known] })).toEqual(only);
    expect(factsOf({ destination: 'Kyoto, Japan', destinations: [{ name: 'Kyoto' }] })).toEqual(
      only,
    );
    expect(
      factsOf({ destination: 'Kyoto', destinations: [known, { ...known, name: 'Nara' }] }),
    ).toHaveLength(2);
  });
  it('says that text is UTF-8 only when it is', () => {
    const text = new TextEncoder().encode('周末买菜');
    expect(withCharset('text/plain', text)).toBe('text/plain;charset=utf-8');
    expect(withCharset('text/plain', new Uint8Array([0xd6, 0xdc]))).toBe('text/plain');
    expect(withCharset('image/png', text)).toBe('image/png');
  });
  it('keeps the addresses that a person kept, and not those of a picture inside', () => {
    const facts = factsOf({
      url: 'https://example.org/tea',
      hero: { photo: { url: 'https://example.org/1.jpg', alt: 'Tea', author: 'Ana', source: 'x' } },
      sample: true,
      destination: { name: 'Uji', id: 'place.1' },
    });
    expect(facts.map(({ path }) => path.join('.'))).toEqual(['url', 'destination.name']);
  });
  it('calls a record by its name', () => {
    expect(titleOf({ payload: { purchase: { title: 'Dinner' } } })).toBe('Dinner');
    expect(titleOf({ payload: { plant: 'Basil', title: '' } }, 'plant')).toBe('Basil');
    expect(titleOf({ payload: { content: 'First line\nSecond' } })).toBe('First line');
    expect(titleOf({ payload: { highlight: { excerpt: 'So we beat on' } } })).toBe('So we beat on');
    expect(titleOf({ payload: { from: id(1) } })).toBeUndefined();
    expect(readable('confirmationNumber')).toBe('Confirmation number');
    expect(readable('itineraryV1')).toBe('Itinerary');
  });
  it('looks at the bytes of a file', () => {
    expect(sniff(new TextEncoder().encode('%PDF-1.7'))).toBe('application/pdf');
    expect(sniff(new TextEncoder().encode('<html><script>'))).toBeUndefined();
  });
});

it('deletes payments before the people in them, and what stands for the whole last', () => {
  const record = (n: number, type: string) => ({ id: id(n), type }) as CloudRecord;
  const header = record(1, 'tupa.trip');
  const person = record(2, 'tupa.participant');
  const plan = record(3, 'tupa.event');
  const payment = record(4, 'tupa.purchase');
  expect(inOrder([header, person, plan, payment], header.id)).toEqual([
    payment,
    plan,
    person,
    header,
  ]);
});
