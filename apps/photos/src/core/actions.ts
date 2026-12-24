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

export async function savePhoto(
  store: RecordStore,
  photo: Photo,
  { caption, day, time, place }: PhotoInput,
  zone: string,
) {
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
  if (!Object.keys(patch).length && !unset.length) return;
  await store.write(photo.zoneId, [
    { kind: 'update', id: photo.id, patch: patch as never, ...(unset.length ? { unset } : {}) },
  ]);
}

export const setFavorite = (store: RecordStore, { zoneId, id }: Photo, favorite: boolean) =>
  store.write(zoneId, [
    favorite
      ? { kind: 'update', id, patch: { favorite } }
      : { kind: 'update', id, patch: {}, unset: ['favorite'] },
  ]);

/** Returns how to bring it back. */
export async function removePhoto(store: RecordStore, { zoneId, id }: Photo) {
  await store.write(zoneId, [{ kind: 'remove', id }]);
  return () => store.write(zoneId, [{ kind: 'restore', id }]);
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
