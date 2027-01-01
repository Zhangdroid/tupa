import { appOf, type InstalledApp } from '@tupa/app-web/apps';
import { useSnapshot } from '@tupa/app-web/records';
import { useClient } from '@tupa/app-web/world';
import type { CloudRecord } from '@tupa/schemas';
import type { TupaClient } from '@tupa/sdk';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRescue } from './keep';
import { readNotes, type Note } from '../core/model';
import type { Ref } from '../core/refs';
import { readThing, readTrips, tripType, type Thing, type Trip } from '../core/things';

interface Library {
  notes: Note[];
  trips: Trip[];
  /** Everything on this device that can be put into a note. */
  things: ReadonlyMap<string, Thing>;
}
const Context = createContext<Library>({ notes: [], trips: [], things: new Map() });
export const useLibrary = () => use(Context);

/** Reads the records once for all screens and sheets. */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const { records } = useSnapshot();
  const library = useMemo(
    () => ({
      notes: readNotes(records),
      trips: readTrips(records),
      things: new Map(records.map((record) => [record.id, readThing(record)])),
    }),
    [records],
  );
  useRescue();
  return <Context value={library}>{children}</Context>;
}

/** What the server said about records that are not on this device, such as the plans of a trip. */
const far = new Map<string, Thing | null>();
let waiting = new Map<string, { ref: Ref; done: (() => void)[] }>();

/** Asks for all records of a page at once. */
function ask(client: TupaClient, ref: Ref) {
  return new Promise<void>((done) => {
    if (!waiting.size)
      queueMicrotask(() => {
        const all = [...waiting.values()];
        waiting = new Map();
        const within = [...Map.groupBy(all, ({ ref }) => ref.zoneId)].map(([zoneId, some]) => ({
          zoneId,
          ids: some.slice(0, 100).map(({ ref }) => ref.id),
        }));
        client
          .inventoryRecords({ view: 'entries', within, limit: 100 })
          .then(({ items }) => {
            for (const { ref } of all) far.set(ref.id, null);
            for (const { record } of items) keepFar(record);
          })
          // Without a connection the note still knows the name.
          .catch(() => {})
          .finally(() => {
            for (const one of all) for (const tell of one.done) tell();
          });
      });
    const known = waiting.get(ref.id);
    if (known) known.done.push(done);
    else waiting.set(ref.id, { ref, done: [done] });
  });
}
export const keepFar = (record: CloudRecord) => {
  const thing = readThing(record);
  far.set(record.id, thing);
  return thing;
};

/** The record as it is now. `null` once it is certain that it is gone, and nothing while nobody knows. */
export function useThing(ref: Ref): Thing | null | undefined {
  const { things } = useLibrary();
  const { zones, home, ready } = useSnapshot();
  const client = useClient();
  const [, look] = useState(0);
  const near = things.get(ref.id);
  const known = far.get(ref.id);
  useEffect(() => {
    if (near || !client || far.has(ref.id)) return;
    let current = true;
    void ask(client, ref).then(() => current && look((n) => n + 1));
    return () => {
      current = false;
    };
  }, [near, client, ref.id]);
  if (near) return near;
  if (known) return known;
  // The server tells only about zones of this person. What a friend shares may still be there.
  if (known === null && !Object.hasOwn(zones, ref.zoneId)) return null;
  return ready && !client && ref.zoneId === home ? null : undefined;
}

/** Where a record opens. The page of the server shows whatever has no app of its own. */
export function placeOf(
  { type, id }: Ref,
  apps: readonly InstalledApp[],
  {
    record,
    trip,
    day,
  }: {
    record?: CloudRecord | undefined;
    /** The trip in whose zone it lies, and the day of a plan. */
    trip?: Trip | undefined;
    day?: string | undefined;
  } = {},
) {
  const { path, href } = appOf({ type, id, payload: record?.payload }, trip?.id);
  if (type === tripType) return `/trip/${id}?view=plan`;
  if (trip) return href + (day ? `&day=${day}` : '');
  if (apps.some((app) => app.path === path)) return href;
  const kinds: Record<string, string> = {
    ...{ photo: 'photos', video: 'videos', audio: 'audio', book: 'books', bookmark: 'notes' },
    ...{ event: 'plans', task: 'plans', reminder: 'plans', place: 'places', person: 'people' },
    ...{ contact: 'people', organization: 'people', expense: 'money', email: 'letters' },
    ...{ file: 'documents', document: 'documents', workout: 'fitness', booking: 'plans' },
  };
  const kind = type.startsWith('tupa.')
    ? (kinds[type.slice(5)] ?? 'other')
    : `app:${type.split('.').slice(0, 2).join('.')}`;
  return `/data?kind=${encodeURIComponent(kind)}`;
}
