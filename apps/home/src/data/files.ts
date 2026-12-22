import type { TupaClient } from '@tupa/sdk';
import { sniff } from './facts';

/** Pictures larger than this are not loaded only to be shown small. */
const largest = 15_000_000;
const edge = 320;
export interface Picture {
  url: string;
  /** Width over height. */
  ratio: number;
}
const pictures = new Map<string, Promise<Picture | undefined>>();
const ready = new Map<string, Picture>();
/** Pages of a photo list, so that memory stays bounded. */
const kept = 400;

let running = 0;
const waiting: (() => void)[] = [];
/** A few at a time, so that a wall of photos does not hold up everything else. */
async function inTurn<T>(work: () => Promise<T>) {
  if (running >= 4) await new Promise<void>((start) => waiting.push(start));
  running++;
  try {
    return await work();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** The small copy, if it was made before. It holds the place of the photo while that loads. */
export const readyPicture = (zoneId: string, hash: string) => ready.get(`${zoneId}/${hash}`);

/** A small copy of a photo, made in this browser. Nothing when it is no picture we can draw. */
export function thumbnail(client: TupaClient, zoneId: string, hash: string, bytes: number | null) {
  if (bytes !== null && bytes > largest) return Promise.resolve(undefined);
  const key = `${zoneId}/${hash}`;
  const known = pictures.get(key);
  if (known) return known;
  const made = inTurn(async () => {
    const data = await client.zoneFile(zoneId, hash);
    const type = sniff(new Uint8Array(data));
    if (!type?.startsWith('image/')) return;
    const image = await createImageBitmap(new Blob([data], { type }));
    const scale = Math.min(1, edge / Math.min(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const ratio = image.width / image.height;
    image.close();
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.82));
    if (!small) return;
    const picture = { url: URL.createObjectURL(small), ratio };
    if (pictures.has(key)) ready.set(key, picture);
    return picture;
  }).catch(() => {
    // The next look tries again.
    pictures.delete(key);
    return undefined;
  });
  pictures.set(key, made);
  if (pictures.size > kept) {
    const [oldest, picture] = pictures.entries().next().value!;
    pictures.delete(oldest);
    ready.delete(oldest);
    void picture.then((old) => old && URL.revokeObjectURL(old.url));
  }
  return made;
}

/** Hands a file to the person under a name. */
export function saveAs(data: BlobPart, name: string, type = 'application/octet-stream') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  // Safari reads the file after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
