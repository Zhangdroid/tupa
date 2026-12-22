import { whenTaken } from '@tupa/app-web/photo/taken';
import type { Payload } from '@tupa/schemas';
import { sniff } from '../data/facts';

const byEnding: Record<string, string> = {
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  epub: 'application/epub+zip',
  md: 'text/markdown',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};

/** What the bytes are. The name and the browser only help where the bytes say nothing. */
export async function formatOf(file: Blob, name: string): Promise<string | undefined> {
  const known = sniff(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
  const told = /^[\w.+-]+\/[\w.+-]+$/.exec(file.type)?.[0];
  return known ?? told ?? byEnding[name.split('.').at(-1)!.toLowerCase()];
}

/** The record that stands for a file. */
export async function describeFile(
  file: Blob,
  name: string,
  hash: string,
): Promise<{ type: string; payload: Payload }> {
  const mime = await formatOf(file, name);
  // A drawing in SVG is a page with words and links, not a picture that a camera made.
  const kind =
    mime === 'image/svg+xml' ? 'file' : (/^(image|video|audio)\//.exec(mime ?? '')?.[1] ?? 'file');
  const payload: Payload = {
    title: name.trim().slice(0, 1024) || 'File',
    assetId: hash,
    ...(mime ? { mime } : {}),
  };
  if (kind === 'image')
    return { type: 'tupa.photo', payload: { ...payload, ...(await whenTaken(file)) } };
  return { type: `tupa.${kind}`, payload };
}
