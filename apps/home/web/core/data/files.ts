import { readPicture, showable } from '@tupa/app-web/photo/readable';
import type { InventoryItem, InventoryPage } from '@tupa/schemas/inventory';
import { thumbnailLimit } from '@tupa/schemas/thumbnails';
import type { TupaClient } from '@tupa/sdk';
import { browserThumbnail } from '@tupa/sdk/browser-thumbnail';
import { sniff } from '@tupa/app-web/uploads/sniff';

/** Originals larger than this are not loaded only to be shown small. */
const largest = 32 * 1024 * 1024;
export interface Picture {
  url: string;
  /** Width over height. */
  ratio: number;
}
class PictureCache {
  readonly pictures = new Map<string, Promise<Picture | undefined>>();
  readonly ready = new Map<string, Picture>();
  readonly skipped = new Set<string>();
  constructor(readonly login: symbol) {}

  drop(key: string) {
    this.pictures.delete(key);
    const old = this.ready.get(key);
    if (old) URL.revokeObjectURL(old.url);
    this.ready.delete(key);
  }
}

const caches = new WeakMap<TupaClient, PictureCache>();

export function releasePictures(client: TupaClient) {
  const cache = caches.get(client);
  if (!cache) return;
  caches.delete(client);
  for (const key of cache.pictures.keys()) cache.drop(key);
}

function cacheOf(client: TupaClient) {
  const cache = caches.get(client);
  if (cache?.login === client.sessionKey) return cache;
  releasePictures(client);
  const fresh = new PictureCache(client.sessionKey);
  caches.set(client, fresh);
  return fresh;
}

const active = (client: TupaClient, cache: PictureCache) =>
  caches.get(client) === cache && client.sessionKey === cache.login;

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
export function readyPicture(client: TupaClient, zoneId: string, hash: string) {
  const cache = caches.get(client);
  return cache && active(client, cache) ? cache.ready.get(`${zoneId}/${hash}`) : undefined;
}

/** Shows the small copy on the server. Without one it makes it from the original and leaves it there. */
async function load(
  client: TupaClient,
  { record, bytes, thumbnail }: InventoryItem,
  current: () => boolean,
) {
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
  if (current()) await client.putThumbnail(zoneId, hash, file).catch(() => {});
  return file;
}

/** A small picture of a photo. Nothing when this browser cannot show it. */
export function thumbnail(client: TupaClient, item: InventoryItem) {
  const key = `${item.record.zoneId}/${item.record.payload.assetId as string}`;
  const cache = cacheOf(client);
  const known = cache.pictures.get(key);
  if (known) return known;
  const current = (): boolean => active(client, cache) && cache.pictures.get(key) === made;
  // Defer the first check until this exact promise is in the cache.
  const made: Promise<Picture | undefined> = Promise.resolve()
    .then(() =>
      inTurn(async () => {
        if (!current()) return;
        const file = await load(client, item, current);
        if (!file || !current()) return;
        const image = await createImageBitmap(file);
        try {
          if (!current()) return;
          const picture = { url: URL.createObjectURL(file), ratio: image.width / image.height };
          cache.ready.set(key, picture);
          return picture;
        } finally {
          image.close();
        }
      }),
    )
    .catch(() => {
      // A late failure must not remove a newer request for the same photo.
      if (current()) cache.drop(key);
      return undefined;
    });
  cache.pictures.set(key, made);
  if (cache.pictures.size > kept) cache.drop(cache.pictures.keys().next().value!);
  return made;
}

/** How much one visit loads to make small copies ahead of time. */
const budget = 300_000_000;

/**
 * Makes the small copies that are still missing, newest first and one at a time, for as long as
 * the page is in view. Photos that came in through an import or an older app get theirs here.
 */
export async function fillThumbnails(client: TupaClient, signal: AbortSignal) {
  const { connection } = navigator as { connection?: { saveData?: boolean; type?: string } };
  if (connection?.saveData || connection?.type === 'cellular') return;
  const cache = cacheOf(client);
  const current = () => !signal.aborted && !document.hidden && active(client, cache);
  const skip = cache.skipped;
  let left = budget;
  let after: InventoryPage['next'] = null;
  do {
    if (!current()) return;
    const page: InventoryPage = await client.inventoryRecords({
      view: 'entries',
      thumbnail: false,
      ...(after ? { after } : {}),
    });
    for (const { record, bytes } of page.items) {
      const hash = record.payload.assetId as string;
      // One that is on the page already makes its own.
      if (cache.pictures.has(`${record.zoneId}/${hash}`)) continue;
      if (bytes === null || bytes > largest || skip.has(hash)) continue;
      if (!current() || (left -= bytes) < 0) return;
      const data = await client.zoneFile(record.zoneId, hash);
      if (!current()) return;
      const made = await readPicture(new Blob([data]))
        .then(browserThumbnail)
        .catch(() => undefined);
      if (!current()) return;
      if (made) await client.putThumbnail(record.zoneId, hash, made.file);
      else {
        skip.add(hash);
        if (skip.size > 500) skip.delete(skip.values().next().value!);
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
