import type { RecordStore, Write } from '@tupa/app-web/records';
import type { CloudRecord, Payload } from '@tupa/schemas';
import { collectionMemberKind, collectionPayload } from '@tupa/schemas/collections';
import { albumType, linkType, type Photo } from './model';

export interface Album {
  id: string;
  zoneId: string;
  title: string;
  /** The newest first, as on the wall. */
  photos: Photo[];
  /** The links that put each photo in it, by the photo. Two devices may have made one each. */
  links: ReadonlyMap<string, readonly string[]>;
}

/**
 * The albums with photos in them, the newest first. Other apps keep collections of books or places,
 * and those are not shown here.
 */
export function readAlbums(records: readonly CloudRecord[], photos: readonly Photo[]): Album[] {
  const links = new Map<string, Map<string, string[]>>();
  for (const { id, type, payload } of records) {
    if (type !== linkType || payload.kind !== collectionMemberKind) continue;
    const { from, to } = payload as { from: string; to: string };
    const own = links.get(from) ?? new Map<string, string[]>();
    links.set(from, own);
    own.set(to, [...(own.get(to) ?? []), id]);
  }
  return records
    .filter(({ type, id }) => type === albumType && links.has(id))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .flatMap(({ id, zoneId, payload }) => {
      const own = links.get(id)!;
      const inside = photos.filter((photo) => own.has(photo.id));
      const title = typeof payload.title === 'string' ? payload.title : '';
      return inside.length ? [{ id, zoneId, title, photos: inside, links: own }] : [];
    });
}

type Undo = () => Promise<unknown>;
type Id = Pick<Photo, 'id'>;
const link = (album: string, photo: Id): Write => ({
  kind: 'create',
  type: linkType,
  payload: { kind: collectionMemberKind, from: album, to: photo.id, origin: 'manual' },
});

/** Returns how to be rid of it again. */
export async function createAlbum(
  store: RecordStore,
  title: string,
  photos: readonly Id[],
  more: Payload = {},
): Promise<Undo> {
  const zoneId = store.getSnapshot().home!;
  const [id] = await store.write(zoneId, [
    { kind: 'create', type: albumType, payload: { ...collectionPayload(title), ...more } },
  ]);
  await store.write(
    zoneId,
    photos.map((photo) => link(id!, photo)),
  );
  return () => store.write(zoneId, [{ kind: 'remove', id: id! }]);
}

/** Leaves out what is in it already. Returns how to take the others out again. */
export async function addToAlbum(
  store: RecordStore,
  { id, zoneId, links }: Album,
  photos: readonly Photo[],
): Promise<Undo> {
  const added = photos.filter((photo) => !links.has(photo.id));
  const ids = await store.write(
    zoneId,
    added.map((photo) => link(id, photo)),
  );
  return () =>
    store.write(
      zoneId,
      ids.map((id) => ({ kind: 'remove', id })),
    );
}

/** The photos stay on the wall. */
export async function takeFromAlbum(
  store: RecordStore,
  { zoneId, links }: Album,
  photos: readonly Photo[],
): Promise<Undo> {
  const ids = photos.flatMap((photo) => links.get(photo.id) ?? []);
  const all = (kind: 'remove' | 'restore') =>
    store.write(
      zoneId,
      ids.map((id) => ({ kind, id })),
    );
  await all('remove');
  return () => all('restore');
}

export const renameAlbum = (store: RecordStore, { id, zoneId }: Album, title: string) =>
  store.write(zoneId, [{ kind: 'update', id, patch: { title: title.trim() } }]);

/** Only the album goes. The photos in it stay. */
export async function removeAlbum(store: RecordStore, { id, zoneId }: Album): Promise<Undo> {
  await store.write(zoneId, [{ kind: 'remove', id }]);
  return () => store.write(zoneId, [{ kind: 'restore', id }]);
}
