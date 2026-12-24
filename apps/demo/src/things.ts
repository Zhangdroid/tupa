import type { Payload } from '@tupa/schemas';
import type { TupaClient } from '@tupa/sdk';
import { examples, links, type Say } from './examples';

export const hashOf = async (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** Sets the clock of the server to some days before now, where it can be set. */
export type Ago = (days: number, hours?: number) => void;

/**
 * Writes all single things of a library: photos, files, notes and what lies in the bin. The demo and
 * the server for reviewers of the App Store share them.
 */
export async function addThings(
  client: TupaClient,
  t: Say,
  fileOf: (name: string) => Promise<ArrayBuffer>,
  ago: Ago = () => {},
) {
  const ids = new Map<string, string>();
  const later: { ago: number; run: () => Promise<unknown> }[] = [];
  // The dates of the examples count from today, and so does the clock while they are written.
  ago(0);
  const list = examples(t).toSorted((a, b) => b.ago - a.ago);
  for (const { ago: days, type, payload, file, key, about, folder, then, binned } of list) {
    later.push({
      ago: days,
      run: async () => {
        let whole: Record<string, unknown> = { ...payload };
        if (folder) whole.folderId = ids.get(folder);
        if (about)
          whole = {
            [type]: {
              ...whole,
              participantId: ids.get('me'),
              [type === 'visit' ? 'placeId' : 'bookId']: ids.get(about),
            },
          };
        if (file) {
          const bytes = await fileOf(file);
          whole.assetId = await hashOf(bytes);
          await client.upload(whole.assetId as string, bytes);
        }
        const full = type.includes('.') ? type : `tupa.${type}`;
        const { id } = await client.create(full, whole as Payload).catch((error: unknown) => {
          throw Error(`The server refused the example ${JSON.stringify(whole)}.`, { cause: error });
        });
        if (key) ids.set(key, id);
        for (const { ago: at, patch } of then ?? [])
          later.push({ ago: at, run: () => client.update(id, patch as Payload) });
        if (binned) later.push({ ago: days / 2, run: () => client.delete(id) });
      },
    });
  }
  // Every step may add a later one.
  for (;;) {
    const next = later.toSorted((a, b) => b.ago - a.ago)[0];
    if (!next) break;
    later.splice(later.indexOf(next), 1);
    ago(next.ago);
    await next.run();
  }
  ago(3);
  for (const [from, to, kind] of links)
    await client.create('tupa.relation', {
      from: ids.get(from)!,
      to: ids.get(to)!,
      kind: `tupa.entity.v1.${kind}`,
      origin: 'manual',
    });
}
