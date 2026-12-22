import { readPicture, showable } from '@tupa/app-web/photo/readable';
import type { InventoryItem, InventoryPage } from '@tupa/schemas/inventory';
import { thumbnailLimit } from '@tupa/schemas/thumbnails';
import type { TupaClient } from '@tupa/sdk';
import { browserThumbnail } from '@tupa/sdk/browser-thumbnail';
import { sniff } from './facts';

/** Originals larger than this are not loaded only to be shown small. */
const largest = 32 * 1024 * 1024;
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

/** Shows the small copy on the server. Without one it makes it from the original and leaves it there. */
async function load(client: TupaClient, { record, bytes, thumbnail }: InventoryItem) {
  const { zoneId } = record;
  const hash = record.payload.assetId as string;
  if (thumbnail) return client.zoneThumbnail(zoneId, hash);
  if (bytes !== null && bytes > largest) return;
  const data = await client.zoneFile(zoneId, hash);
  const type = sniff(new Uint8Array(data));
  const original = new Blob([data], type ? { type } : {});
  if (data.byteLength <= thumbnailLimit)
    return type?.startsWith('image/') ? showable(original) : undefined;
  const { file } = await browserThumbnail(await readPicture(original));
  // Only the next visit gains from it, so a failure here must not cost the picture now.
  await client.putThumbnail(zoneId, hash, file).catch(() => {});
  return file;
}

/** Makes the small copy of a photo that was just sent, while the original is still at hand. */
export async function sendThumbnail(client: TupaClient, zoneId: string, hash: string, photo: Blob) {
  if (photo.size <= thumbnailLimit) return;
  const { file } = await browserThumbnail(await readPicture(photo));
  await client.putThumbnail(zoneId, hash, file);
}

/** A small picture of a photo. Nothing when this browser cannot show it. */
export function thumbnail(client: TupaClient, item: InventoryItem) {
  const key = `${item.record.zoneId}/${item.record.payload.assetId as string}`;
  const known = pictures.get(key);
  if (known) return known;
  const made = inTurn(async () => {
    const file = await load(client, item);
    if (!file) return;
    const image = await createImageBitmap(file);
    const picture = { url: URL.createObjectURL(file), ratio: image.width / image.height };
    image.close();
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

/** How much one visit loads to make small copies ahead of time. */
const budget = 300_000_000;
/** Photos that this browser cannot read, such as a broken one. Another browser may. */
const unreadable = 'tupa-data-unreadable';
const skipped = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(unreadable) ?? '[]') as string[]);
  } catch {
    return new Set<string>();
  }
};

/**
 * Makes the small copies that are still missing, newest first and one at a time, for as long as
 * the page is in view. Photos that came in through an import or an older app get theirs here.
 */
export async function fillThumbnails(client: TupaClient, signal: AbortSignal) {
  const { connection } = navigator as { connection?: { saveData?: boolean; type?: string } };
  if (connection?.saveData || connection?.type === 'cellular') return;
  const skip = skipped();
  let left = budget;
  let after: InventoryPage['next'] = null;
  do {
    const page: InventoryPage = await client.inventoryRecords({
      view: 'entries',
      thumbnail: false,
      ...(after ? { after } : {}),
    });
    for (const { record, bytes } of page.items) {
      const hash = record.payload.assetId as string;
      // One that is on the page already makes its own.
      if (pictures.has(`${record.zoneId}/${hash}`)) continue;
      if (bytes === null || bytes > largest || skip.has(hash)) continue;
      if (signal.aborted || document.hidden || (left -= bytes) < 0) return;
      const data = await client.zoneFile(record.zoneId, hash);
      const made = await readPicture(new Blob([data]))
        .then(browserThumbnail)
        .catch(() => undefined);
      if (made) await client.putThumbnail(record.zoneId, hash, made.file);
      else {
        skip.add(hash);
        try {
          localStorage.setItem(unreadable, JSON.stringify([...skip].slice(-500)));
        } catch {
          // Without storage it is only tried again on the next visit.
        }
      }
    }
    after = page.next;
  } while (after && !signal.aborted);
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
