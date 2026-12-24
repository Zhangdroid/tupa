import type { CloudRecord } from '@tupa/schemas';
import type { TupaClient } from '@tupa/sdk';
import { uuid7 } from '@tupa/sdk/uuid';
import { fileTypes, type FileType } from '../data/formats';

/** The record of the same file, whatever kind it was given, also a deleted one. */
export async function findUpload(
  client: TupaClient,
  source: string,
  type?: FileType,
): Promise<CloudRecord | undefined> {
  for (const deleted of ['0', '1']) {
    const filter = { source, deleted, ...(type ? { type } : {}) };
    const [found] = (await client.timeline(filter)).items;
    if (found) return found;
  }
  return undefined;
}

export const isFile = ({ type, payload }: CloudRecord) =>
  (fileTypes as readonly string[]).includes(type) && typeof payload.assetId === 'string';

/**
 * Gives a file another kind. A record keeps its type for good, so a new one takes over all that it
 * says, with the day it was added, and the old one goes. Trying again after a failure goes on where
 * it stopped. Gives the new record back.
 */
export async function refile(client: TupaClient, record: CloudRecord, type: FileType) {
  const { id, zoneId, source } = record;
  const payload = { ...record.payload, addedAt: record.payload.addedAt ?? record.createdAt };
  const before = source ? await findUpload(client, source, type) : undefined;
  const next = before?.id ?? uuid7();
  await client.push([
    before
      ? { id: next, op: uuid7(), deleted: false, patch: payload }
      : { id: next, op: uuid7(), type, patch: payload, ...(source ? { source } : {}) },
  ]);
  const kept = await client.setDeleted(zoneId, [record], true);
  if (kept.length) throw Error('not_refiled');
  // Everything is in the new one. If this fails, the old one waits in the bin.
  await client.erase({ zoneId, id }).catch(() => {});
  return client.get(next);
}
