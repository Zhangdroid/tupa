import { whenTaken } from '@tupa/app-web/photo/taken';
import type { Payload } from '@tupa/schemas';
import { sniff } from '../data/facts';
import { formatOfName, typeOfFormat, type FileType } from '../data/formats';

/** What the bytes are. The name and the browser only help where the bytes say nothing. */
export async function formatOf(file: Blob, name: string): Promise<string | undefined> {
  const known = sniff(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
  const told = /^[\w.+-]+\/[\w.+-]+$/.exec(file.type)?.[0];
  // Browsers take a program in TypeScript for a film, because old films have the same ending.
  return known ?? formatOfName(name) ?? (told === 'video/mp2t' ? undefined : told);
}

/** The record that stands for a file. */
export async function describeFile(
  file: Blob,
  name: string,
  hash: string,
): Promise<{ type: FileType; payload: Payload }> {
  const mime = await formatOf(file, name);
  const type = typeOfFormat(mime);
  const payload: Payload = {
    title: name.trim().slice(0, 1024) || 'File',
    assetId: hash,
    ...(mime ? { mime } : {}),
  };
  return {
    type,
    payload: type === 'tupa.photo' ? { ...payload, ...(await whenTaken(file)) } : payload,
  };
}
