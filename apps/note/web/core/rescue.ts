import type { RecordStore } from '@tupa/app-web/records';
import { saveNote, type Draft } from './actions';
import { readNotes } from './model';

/** What was written on this device and may not have arrived yet, by the ID of the note. */
export type Kept = Record<string, Draft>;

/**
 * Of two devices that change one text without a connection, the server keeps the later text and may never see the
 * other one. Once everything is sent, this looks whether the words of this device are there or among the earlier
 * versions. If they are nowhere, they become a note of their own, so nobody loses a line.
 * Returns the titles of the notes it made.
 */
export async function rescue(
  store: RecordStore,
  kept: Kept,
  wasSaid: (zoneId: string, id: string, content: string) => Promise<boolean>,
) {
  const made: string[] = [];
  const notes = new Map(readNotes(store.getSnapshot().records).map((note) => [note.id, note]));
  for (const [id, draft] of Object.entries(kept)) {
    const note = notes.get(id);
    if (!note || note.content === draft.content || !draft.content.trim()) continue;
    if (await wasSaid(note.zoneId, id, draft.content)) continue;
    await saveNote(store, undefined, draft);
    made.push(draft.title || note.title);
  }
  return made;
}
