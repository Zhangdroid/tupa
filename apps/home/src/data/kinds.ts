import type { IconName } from '@tupa/controls';
import type { InventoryQuery, InventoryZone } from '@tupa/schemas/inventory';

/**
 * What people call a group of record types. A type of an installed app belongs to its app. What
 * someone puts here to find it again comes first: only the first few stand in plain sight.
 */
const builtin = {
  photos: ['photo', 'photo'],
  trips: ['suitcase', 'trip'],
  notes: ['notebook', 'note bookmark collection tag'],
  documents: ['receipt', 'file document folder'],
  books: ['books', 'book highlight'],
  videos: ['film', 'video'],
  audio: ['music', 'audio'],
  plans: ['calendar', 'event booking task reminder visit'],
  money: ['coin', 'expense purchase repayment repaymentReversal'],
  people: ['person', 'person contact organization participant'],
  places: ['pin', 'place location'],
  letters: ['letter', 'email conversation message'],
  fitness: ['kettlebell', 'workout exercise'],
} as const satisfies Record<string, readonly [IconName, string]>;

export type BuiltinKind = keyof typeof builtin | 'other';
export interface Kind {
  /** A built-in kind, or `app:` and the ID of an app, such as `app:app.herbs`. */
  id: string;
  icon: IconName;
  types: string[];
  count: number;
}

const kindOf = new Map<string, [BuiltinKind, IconName]>(
  Object.entries(builtin).flatMap(([kind, [icon, names]]) =>
    names
      .split(' ')
      .map((name): [string, [BuiltinKind, IconName]] => [
        `tupa.${name}`,
        [kind as BuiltinKind, icon],
      ]),
  ),
);
const order = Object.keys(builtin);

/** `app.herbs` for `app.herbs.item`, and nothing for a type of Tupa itself or of this app. */
export const appOf = (type: string) =>
  /^(tupa|app\.home)\./.test(type) ? undefined : type.split('.').slice(0, 2).join('.');

/** What the links between things are made of. Nobody put them there, so they are never counted. */
export const relation = 'tupa.relation';

/** The parts that Tupa's own apps keep stand with the things they belong to. */
const ours: Record<string, BuiltinKind> = { book: 'books', clip: 'notes' };

export function describeType(type: string): { kind: string; icon: IconName } {
  const app = appOf(type);
  // The lists of the app Books are books too. Two buttons with one name would be a riddle.
  const name = app?.slice(4) ?? '';
  const same = (ours[name] ?? name) as BuiltinKind;
  if (same in builtin) return { kind: same, icon: builtin[same as keyof typeof builtin][0] };
  if (app) return { kind: `app:${app}`, icon: 'parcel' };
  const [kind, icon] = kindOf.get(type) ?? ['other', 'chip'];
  return { kind, icon };
}

/** Every kind that has something in it. Nothing is left out: what no kind claims is `other`. */
export function kindsIn(zones: readonly InventoryZone[]): Kind[] {
  const kinds = new Map<string, Kind>();
  for (const { types } of zones)
    for (const { type, count } of types) {
      if (type === relation) continue;
      const { kind: id, icon } = describeType(type);
      const kind = kinds.get(id) ?? { id, icon, types: [], count: 0 };
      if (!kind.types.includes(type)) kind.types.push(type);
      kind.count += count;
      kinds.set(id, kind);
    }
  return [...kinds.values()].sort(inOrder);
}
const place = ({ id }: Kind) =>
  id === 'other' ? order.length + 1 : id.startsWith('app:') ? order.length : order.indexOf(id);
const inOrder = (a: Kind, b: Kind) => place(a) - place(b) || a.id.localeCompare(b.id);

/** A kind that ran out stays, so that the list of someone who deletes the last one stays too. */
export function keepKinds(kinds: readonly Kind[], before: readonly Kind[]): readonly Kind[] {
  const gone = before.filter(({ id }) => !kinds.some((kind) => kind.id === id));
  if (!gone.length) return kinds;
  return [...kinds, ...gone.map((kind) => ({ ...kind, count: 0 }))].sort(inOrder);
}

/** What a zone holds besides the record that stands for it. */
export function contentsOf(zone: InventoryZone): InventoryZone {
  const { header } = zone;
  if (!header) return zone;
  const types = zone.types.map(({ type, count }) => ({
    type,
    count: type === header.type ? count - 1 : count,
  }));
  return { ...zone, types: types.filter(({ count }) => count > 0) };
}

/** Everything in a zone, so that the kinds add up to it. */
export const thingsIn = ({ types }: Pick<InventoryZone, 'types'>) =>
  types.reduce((sum, { type, count }) => (type === relation ? sum : sum + count), 0);

export type Scope = NonNullable<InventoryQuery['within']>[number];
