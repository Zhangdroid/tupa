import type { RecordStore } from '@tupa/app-web/records';
import { firstWords, noteType, type Note } from './model';
import { photoType } from './things';
import type { Ref } from './refs';

/** As much as a title can hold on the server, with room for signs that take several bytes. */
export const longestTitle = 300;

type Known = Pick<Note, 'id' | 'zoneId'>;
export interface Draft {
  title: string;
  content: string;
}
/** Nothing worth keeping was written. */
export const isBlank = ({ title, content }: Draft) => !title.trim() && !content.trim();

/** What the record of a note holds. Without a title its first words name it, and follow when they change. */
export function payloadOf({ title, content }: Draft, when = new Date()) {
  const own = title.trim().slice(0, longestTitle);
  return {
    title: own || firstWords(content) || '…',
    content,
    editedAt: when.toISOString(),
    ...(own ? {} : { untitled: true }),
  };
}

/** Keeps the note as it is now. The first time it makes the record. */
export async function saveNote(
  store: RecordStore,
  note: Known | undefined,
  draft: Draft,
  now?: Date,
): Promise<Known> {
  const payload = payloadOf(draft, now);
  if (!note) {
    const zoneId = store.getSnapshot().home!;
    const [id] = await store.write(zoneId, [{ kind: 'create', type: noteType, payload }]);
    return { zoneId, id: id! };
  }
  const { id, zoneId } = note;
  await store.write(zoneId, [
    { kind: 'update', id, patch: payload, ...(payload.untitled ? {} : { unset: ['untitled'] }) },
  ]);
  return { id, zoneId };
}

export const setStar = (store: RecordStore, { zoneId, id }: Known, star: boolean) =>
  store.write(zoneId, [
    star
      ? { kind: 'update', id, patch: { star } }
      : { kind: 'update', id, patch: {}, unset: ['star'] },
  ]);

/** Returns how to bring it back. */
export async function removeNote(store: RecordStore, { zoneId, id }: Known) {
  await store.write(zoneId, [{ kind: 'remove', id }]);
  return () => store.write(zoneId, [{ kind: 'restore', id }]);
}

/** A photo from this device becomes one of the person's photos. The note only points to it. */
export async function addPhoto(
  store: RecordStore,
  file: File,
  payload: { takenAt?: string; location?: { lat: number; lng: number } },
): Promise<Ref> {
  const zoneId = store.getSnapshot().home!;
  const [id] = await store.write(zoneId, [
    {
      ...{ kind: 'create', type: photoType, file },
      payload: { ...payload, ...(file.name ? { title: file.name } : {}), mime: file.type },
    },
  ]);
  return { type: photoType, zoneId, id: id! };
}
