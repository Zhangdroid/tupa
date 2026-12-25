import type { Authorizations } from '@tupa/schemas/authorizations';
import type { InventoryZone } from '@tupa/schemas/inventory';
import { describeType, relation, thingsIn, type Scope } from './kinds';

/** `fields` is a part of a record, and `suggest` an edit that waits for the owner's yes. */
export type Can = 'edit' | 'view' | 'suggest' | 'fields';

/** Someone or something besides the owner that can open a thing. */
export interface Reader {
  id: string;
  /** How someone got into this zone. The rest opens more than one, and ends everywhere at once. */
  via?: InventoryZone['people'][number]['via'];
  kind: 'person' | 'link' | 'app' | 'token';
  /** Missing for a token and a link, and for an app the ID stands in. */
  name?: string;
  can: Can;
  /** The names of the fields, when it is not the whole record. */
  fields?: string[];
  /** An invitation that nobody has accepted yet. */
  waiting?: boolean;
  /** In milliseconds. Missing when it lasts until the owner ends it. */
  until?: number;
}

/** What a reader reaches. Everything is left out that does not narrow it. */
interface Door extends Omit<Reader, 'until'> {
  until: number;
  zoneId?: string;
  types?: string[];
  ids?: string[];
  /** The type of the one record in `ids`, where the grant says it. */
  type?: string;
  /** Only zones that are one thing of this app, such as the trips. */
  header?: string;
}

/** Exact records of a one-time selection, by the ID of its grant. */
export type Selections = ReadonlyMap<string, readonly string[]>;

const year = 365 * 24 * 60 * 60 * 1000;
const endless = 50 * year;

/** Tools of an app reach its zones, which are told by their first record. */
const headerOf = (app: string) => (app === 'trip' ? 'tupa.trip' : `app.${app}.`);

export function doorsOf(
  { apps, personalTokens }: Pick<Authorizations, 'apps' | 'personalTokens'>,
  selections: Selections = new Map(),
): Door[] {
  const doors: Door[] = personalTokens.map(({ id, scope, zoneId, expiresAt }) => ({
    id,
    kind: 'token',
    can: scope === 'write' ? 'edit' : 'view',
    until: expiresAt,
    ...(zoneId ? { zoneId } : {}),
  }));
  for (const { appId, grants } of apps)
    for (const grant of grants) {
      const door = { id: appId, kind: 'app' as const, name: appId, until: grant.expiresAt };
      if (grant.kind === 'proposal')
        doors.push({
          ...door,
          zoneId: grant.zoneId,
          ids: [grant.recordId],
          type: grant.type,
          can: 'suggest',
          fields: grant.fields,
        });
      else if (grant.kind === 'evidence')
        doors.push({
          ...door,
          zoneId: grant.zoneId,
          can: 'fields',
          ...('policy' in grant.access
            ? { types: grant.access.policy.recordTypes }
            : { ids: [...(selections.get(grant.id) ?? [])] }),
        });
      else if (grant.kind === 'app') {
        const { zoneId, connection } = grant;
        const at = { ...door, zoneId, ...(connection ? { name: connection.clientName } : {}) };
        if (grant.types.length) doors.push({ ...at, types: grant.types, can: 'edit' });
        for (const entry of grant.access)
          doors.push(
            'fields' in entry
              ? { ...at, types: [entry.type], can: 'fields', fields: entry.fields }
              : { ...at, types: [entry.type], can: entry.mode === 'write' ? 'edit' : 'view' },
          );
        for (const { app, mode } of grant.apps ?? []) {
          const { zoneId: _, ...anywhere } = at;
          doors.push({
            ...anywhere,
            header: headerOf(app),
            can: mode === 'write' ? 'edit' : 'view',
          });
        }
      }
      // A personal view shows this person something of another owner, so it opens nothing here.
    }
  return doors;
}

const matches = (pattern: string, type: string) =>
  pattern.endsWith('.') ? type.startsWith(pattern) : type === pattern;

/** Whether the door leads into this zone, and to which types there. `null` is every type. */
function reach(door: Door, zone: InventoryZone): string[] | null | undefined {
  if (door.zoneId && door.zoneId !== zone.id) return;
  const here = zone.types.map(({ type }) => type);
  if (door.header) {
    const opens = !zone.personal && here.some((type) => matches(door.header!, type));
    return opens ? null : undefined;
  }
  if (!door.types) return null;
  const types = here.filter((type) => door.types!.includes(type));
  return types.length ? types : undefined;
}

const strength: Record<Can, number> = { fields: 0, suggest: 1, view: 2, edit: 3 };

/**
 * Who else can open one record, or a whole zone when no record is given. One line for each reader,
 * with the most that they can do.
 */
export function readersOf(
  zone: InventoryZone,
  doors: readonly Door[],
  record?: { id: string; type: string },
): Reader[] {
  const readers: Reader[] = zone.people.map(({ id, via, name, role, state, expiresAt }) => ({
    id,
    via,
    ...(state === 'link' ? { kind: 'link' } : { kind: 'person', name }),
    can: role,
    ...(expiresAt === null ? {} : { until: expiresAt }),
    ...(state === 'active' || state === 'link' ? {} : { waiting: true }),
  }));
  const found = new Map<string, Door>();
  for (const door of doors) {
    const types = reach(door, zone);
    if (types === undefined) continue;
    if (record && types && !types.includes(record.type)) continue;
    if (record && door.ids && !door.ids.includes(record.id)) continue;
    if (door.ids && !door.ids.length) continue;
    const key = `${door.kind} ${door.id}`;
    const known = found.get(key);
    if (!known || strength[door.can] > strength[known.can]) found.set(key, door);
  }
  const now = Date.now();
  for (const { id, kind, name, can, fields, until } of found.values())
    readers.push({
      id,
      kind,
      ...(name === undefined ? {} : { name }),
      can,
      ...(fields ? { fields } : {}),
      ...(until - now < endless ? { until } : {}),
    });
  return readers;
}

/**
 * Who could open a record of the person if it were here, of this kind: once it is back from the bin,
 * or once it has another kind.
 */
export function readersOnce(
  zone: InventoryZone,
  doors: readonly Door[],
  record: { id: string; type: string },
) {
  const { type } = record;
  const types = [...zone.types.filter((one) => one.type !== type), { type, count: 1 }];
  return readersOf({ ...zone, types }, doors, record);
}

/** Who can open new things of these types among those of the person, also the first of its kind. */
export function readersOfNew(
  zones: readonly InventoryZone[],
  doors: readonly Door[],
  types: readonly string[],
) {
  const home = zones.find(({ personal }) => personal);
  if (!home) return [];
  return types.flatMap((type) => readersOnce(home, doors, { id: '', type }));
}

/** Whoever has not accepted an invitation yet opens nothing until then. */
const isIn = ({ waiting }: Reader) => !waiting;
const anyone = () => true;

/** How many things someone else can open, and who. An invitation counts once someone accepts it. */
export function openThings(
  zones: readonly InventoryZone[],
  doors: readonly Door[],
  counts: (reader: Reader) => boolean = isIn,
) {
  let count = 0;
  const readers = new Map<string, Reader>();
  for (const zone of zones) {
    // What lies in the bin as a whole has no first record, and nobody opens it there.
    if (!zone.personal && !zone.header) continue;
    const here = readersOf(zone, doors).filter(counts);
    for (const reader of here) readers.set(`${reader.kind} ${reader.name ?? reader.id}`, reader);
    if (!zone.personal) {
      if (here.length) count += thingsIn(zone);
      continue;
    }
    const open = new Set<string>();
    const ids = new Set<string>();
    for (const door of doors) {
      const types = reach(door, zone);
      if (types === undefined) continue;
      if (door.ids) for (const id of door.ids) ids.add(id);
      else for (const type of types ?? zone.types.map(({ type }) => type)) open.add(type);
    }
    open.delete(relation);
    // A picked record of an open type counts twice here, which is rare and errs on the safe side.
    count +=
      zone.types.reduce((sum, { type, count }) => (open.has(type) ? sum + count : sum), 0) +
      ids.size;
  }
  return { count, readers: [...readers.values()] };
}

/**
 * Everyone who can open something, with how many things that is. Who can open the most comes first.
 * `ids` are all that one name goes by, so that it can end at once, `own` what they reach by, and
 * `places` what someone shares with them. Whoever was invited stands here too.
 */
export function reachOf(zones: readonly InventoryZone[], doors: readonly Door[]) {
  const alone = zones.map((zone) => ({ ...zone, people: [] }));
  // Links have no name, so all of them are one line.
  const keyOf = ({ kind, id, name }: Pick<Reader, 'kind' | 'id' | 'name'>) =>
    kind === 'link' ? kind : `${kind} ${name ?? id}`;
  const all = new Map(openThings(zones, doors, anyone).readers.map((one) => [keyOf(one), one]));
  return [...all]
    .map(([key, reader]) => {
      if (reader.kind === 'app' || reader.kind === 'token') {
        const own = doors.filter((door) => keyOf(door) === key);
        const ids = [...new Set(own.map(({ id }) => id))];
        return { reader, count: openThings(alone, own).count, ids, own, places: [] };
      }
      const places = zones.filter(
        (zone) => zone.header && readersOf(zone, []).some((one) => keyOf(one) === key),
      );
      return { reader, count: openThings(places, [], anyone).count, ids: [], own: [], places };
    })
    .toSorted((a, b) => b.count - a.count);
}
export type Reach = ReturnType<typeof reachOf>[number];

/** The same for the server, to list what apps and assistants can open. */
export function appScopes(
  zones: readonly InventoryZone[],
  doors: readonly Door[],
  view: 'things' | 'entries',
): Scope[] {
  const scopes = zones.flatMap((zone): Scope[] => {
    const here = doors.flatMap((door): Scope[] => {
      const types = reach(door, zone);
      if (types === undefined || (door.ids && !door.ids.length)) return [];
      if (view === 'things' && !zone.personal) return [{ zoneId: zone.id }];
      return [
        {
          zoneId: zone.id,
          ...(types ? { types } : {}),
          ...(door.ids ? { ids: door.ids } : {}),
        },
      ];
    });
    const whole = here.find(({ types, ids }) => !types && !ids);
    return whole ? [whole] : here;
  });
  const everywhere = doors.find((door) => !door.zoneId && !door.header && !door.types && !door.ids);
  return everywhere ? [{}] : scopes;
}

/** How many things of each kind other people, or apps and assistants, can open. */
export function openKinds(
  zones: readonly InventoryZone[],
  doors: readonly Door[],
  who: 'people' | 'apps',
) {
  const kinds = new Map<string, number>();
  const add = (type: string, count: number) => {
    const { kind } = describeType(type);
    kinds.set(kind, (kinds.get(kind) ?? 0) + count);
  };
  let total = 0;
  for (const zone of zones) {
    const reached = doors.map((door) => (door.ids ? undefined : reach(door, zone)));
    const types = zone.types.filter(({ type }) =>
      who === 'people'
        ? zone.people.length > 0
        : reached.some((types) => types === null || types?.includes(type)),
    );
    for (const { type, count } of types) if (type !== relation) add(type, count);
    let things = thingsIn({ types });
    if (who === 'apps') {
      // Records that were picked one by one. Not every grant says what kind they are.
      const picked = new Map<string, string | undefined>();
      for (const door of doors)
        if (door.ids && reach(door, zone) !== undefined)
          for (const id of door.ids) picked.set(id, door.type ?? picked.get(id));
      for (const [id, type] of picked) {
        if (type && types.some((open) => open.type === type)) picked.delete(id);
        else if (type) add(type, 1);
      }
      things = Math.min(thingsIn(zone), things + picked.size);
    }
    total += things;
  }
  return { total, kinds };
}
