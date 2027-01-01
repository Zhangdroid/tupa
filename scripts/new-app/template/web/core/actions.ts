import { homeZone, type RecordStore } from '@tupa/app-web/records';
import { directory, type Item, itemType } from './model';

export interface ItemInput {
  title: string;
  day: string;
  notes: string;
}

export async function saveItem(store: RecordStore, input: ItemInput, before?: Item) {
  const payload = { ...input, title: input.title.trim(), notes: input.notes.trim() };
  if (before) await store.write(before.zoneId, [{ kind: 'update', id: before.id, patch: payload }]);
  else
    await store.write(await homeZone(store, directory), [
      { kind: 'create', type: itemType, payload },
    ]);
}

/** Returns how to bring it back. */
export async function removeItem(store: RecordStore, { zoneId, id }: Item) {
  await store.write(zoneId, [{ kind: 'remove', id }]);
  return () => store.write(zoneId, [{ kind: 'restore', id }]);
}
