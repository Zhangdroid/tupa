import type { View } from '@tupa/app-web/photo/view';
import type { RecordStore, Write } from '@tupa/app-web/records';
import { toInstant } from '@tupa/app-web/time';
import { describeFile } from '@tupa/app-web/uploads/describe';
import type { Point } from '@tupa/app-web/world';
import type { Photo } from './model';

export interface PhotoInput {
  caption: string;
  day: string;
  /** Empty keeps the time that is known, or none. */
  time: string;
  /** `null` takes the place off, and nothing leaves it as it is. */
  place?: (Point & { timeZone?: string | undefined }) | null | undefined;
}

const pad = (value: number) => String(value).padStart(2, '0');
/** How far the clock of a zone is from UTC at that time, such as `+09:00`. */
function offsetOf(day: string, time: string, timeZone: string) {
  const minutes =
    (Date.parse(`${day}T${time}:00Z`) - Date.parse(toInstant(day, time, timeZone))) / 6e4;
  const size = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
}

/** What to write, or nothing when all of it is as before. */
function changeOf(
  photo: Photo,
  { caption, day, time, place }: PhotoInput,
  zone: string,
): Write | undefined {
  const patch: Record<string, unknown> = {};
  const unset: string[] = [];
  if (caption.trim() !== photo.caption) {
    if (caption.trim()) patch.title = caption.trim();
    else unset.push('title');
  }
  const timeZone = place?.timeZone;
  if (day !== photo.day || time !== photo.time || (timeZone && photo.takenAt)) {
    const clock = time || photo.time || '12:00';
    const known = /(Z|[+-]\d\d:\d\d)$/.exec(photo.takenAt ?? '')?.[0];
    const offset = !timeZone && known ? known : offsetOf(day, clock, timeZone ?? zone);
    patch.takenAt = `${day}T${clock}:00${offset}`;
  }
  if (place) patch.location = { lat: place.latitude, lng: place.longitude };
  else if (place === null && photo.place) unset.push('location');
  if (!Object.keys(patch).length && !unset.length) return undefined;
  return {
    kind: 'update',
    id: photo.id,
    patch: patch as never,
    ...(unset.length ? { unset } : {}),
  };
}

/** Writes at most once for each zone, so that a hundred photos change in one step. */
async function writeEach(
  store: RecordStore,
  photos: readonly Photo[],
  writeFor: (photo: Photo) => Write | undefined,
) {
  for (const [zoneId, own] of Map.groupBy(photos, (photo) => photo.zoneId)) {
    const writes = own.flatMap((photo) => writeFor(photo) ?? []);
    if (writes.length) await store.write(zoneId, writes);
  }
}

export const savePhoto = (store: RecordStore, photo: Photo, input: PhotoInput, zone: string) =>
  writeEach(store, [photo], () => changeOf(photo, input, zone));

/** Says of all of them where they were taken. Returns how to take it back. */
export async function placePhotos(
  store: RecordStore,
  photos: readonly Photo[],
  place: NonNullable<PhotoInput['place']>,
  zone: string,
) {
  await writeEach(store, photos, (photo) => changeOf(photo, { ...photo, place }, zone));
  return () =>
    writeEach(store, photos, ({ id, place: before, takenAt }) => ({
      kind: 'update',
      id,
      patch: {
        ...(before && { location: { lat: before.latitude, lng: before.longitude } }),
        ...(takenAt && { takenAt }),
      },
      ...(before ? {} : { unset: ['location'] }),
    }));
}

/** Turns or cuts a photo, or shows all of it again. Returns how to take it back. */
export async function setView(store: RecordStore, photo: Photo, view: View | undefined) {
  const write = (next: View | undefined) =>
    writeEach(store, [photo], ({ id }) =>
      next
        ? { kind: 'update', id, patch: { view: { ...next } } }
        : { kind: 'update', id, patch: {}, unset: ['view'] },
    );
  await write(view);
  return () => write(photo.view);
}

export const setFavorite = (store: RecordStore, photos: readonly Photo[], favorite: boolean) =>
  writeEach(store, photos, (photo) =>
    photo.favorite === favorite
      ? undefined
      : favorite
        ? { kind: 'update', id: photo.id, patch: { favorite } }
        : { kind: 'update', id: photo.id, patch: {}, unset: ['favorite'] },
  );

/** Returns how to bring them back. */
export async function removePhotos(store: RecordStore, photos: readonly Photo[]) {
  await writeEach(store, photos, ({ id }) => ({ kind: 'remove', id }));
  return () => writeEach(store, photos, ({ id }) => ({ kind: 'restore', id }));
}

/** Without a server, such as among the samples, the files go straight into the store. */
export async function addFiles(store: RecordStore, files: readonly { name: string; file: Blob }[]) {
  const { home } = store.getSnapshot();
  const writes: Write[] = [];
  for (const { name, file } of files) {
    // The store finds out the hash, and names the file by it.
    const { type, payload } = await describeFile(file, name, '');
    delete payload.assetId;
    writes.push({ kind: 'create', type, payload, file });
  }
  return store.write(home!, writes);
}
