import type { Payload } from '@tupa/schemas';
import { readPicture } from '../photos/readable';
import { whenTaken } from '../photos/taken';
import { formatOfName, typeOfFormat, type FileType } from './formats';
import { sniff } from './sniff';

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
  if (type === 'tupa.photo') Object.assign(payload, await whenTaken(file), await sizeOf(file));
  if (type === 'tupa.video') Object.assign(payload, await filmFacts(file));
  return { type, payload };
}

/** The shape of a photo, so that a page keeps its place before it loads. */
async function sizeOf(file: Blob) {
  // Unit tests have no pictures. A format that this browser can't read is kept without it.
  if (typeof createImageBitmap === 'undefined') return {};
  try {
    const picture = await readPicture(file);
    const { width, height } = picture;
    picture.close();
    return { width, height };
  } catch {
    return {};
  }
}

/** The shape and the length of a film, as far as this browser can play it. */
async function filmFacts(file: Blob): Promise<Payload> {
  if (typeof document === 'undefined') return {};
  const film = document.createElement('video');
  film.preload = 'metadata';
  film.src = URL.createObjectURL(file);
  try {
    await new Promise((done, failed) => {
      film.onloadedmetadata = done;
      film.onerror = failed;
      setTimeout(failed, 5000);
    });
    const { videoWidth: width, videoHeight: height, duration } = film;
    return {
      ...(width && height ? { width, height } : {}),
      ...(Number.isFinite(duration) ? { duration: Math.round(duration) } : {}),
    };
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(film.src);
  }
}
