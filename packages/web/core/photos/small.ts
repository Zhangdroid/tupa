import { browserThumbnail } from '@tupa/sdk/browser-thumbnail';
import { useEffect, useState } from 'react';
import { useRecords, type RecordStore } from '../records';
import { sniff } from '../uploads/sniff';
import { readPicture, showable } from './readable';
import { drawView, showView, type View, viewKey } from './view';

/** A file of a record. A film gives its first picture. */
export interface Shot {
  zoneId: string;
  assetId: string;
  isFilm?: boolean;
  /** Turned, or a part of it. */
  view?: View | undefined;
}
/** One file can be shown in several ways. */
const keyOf = ({ assetId, view }: Shot) => assetId + viewKey(view);
export interface SmallPicture {
  url: string;
  /** Width over height. */
  ratio: number;
}

/** How many stay in memory: what several screens show. */
const kept = 600;
const small = new Map<string, SmallPicture>();
const coming = new Map<string, Promise<SmallPicture | undefined>>();

let running = 0;
const waiting: (() => void)[] = [];
/** A few at a time and the last asked for first, because that is where someone has scrolled to. */
async function inTurn<T>(work: () => Promise<T>) {
  if (running >= 6) await new Promise<void>((start) => waiting.push(start));
  running++;
  try {
    return await work();
  } finally {
    running--;
    waiting.pop()?.();
  }
}

/** A picture from near the start of a film, where it is seldom black. */
async function stillOf(file: Blob) {
  const film = document.createElement('video');
  film.muted = true;
  film.playsInline = true;
  film.preload = 'auto';
  film.src = URL.createObjectURL(file);
  const event = (name: 'loadeddata' | 'seeked') =>
    new Promise((done, failed) => {
      film.addEventListener(name, done, { once: true });
      film.addEventListener('error', failed, { once: true });
      setTimeout(failed, 8000);
    });
  try {
    await event('loadeddata');
    film.currentTime = Math.min(0.5, film.duration / 4 || 0);
    await event('seeked');
    return await createImageBitmap(film);
  } finally {
    URL.revokeObjectURL(film.src);
  }
}

async function load(store: RecordStore, { zoneId, assetId, isFilm, view }: Shot) {
  // A small part of a small copy would be blurred.
  if (view && view.width * view.height < 0.4) {
    const original = await store.file(zoneId, assetId).catch(() => undefined);
    if (original) {
      const { file, width, height } = await drawView(await readPicture(original), view, 800);
      return { url: URL.createObjectURL(file), ratio: width / height };
    }
  }
  let file = await store.thumbnail(zoneId, assetId);
  if (!file) {
    const original = await store.file(zoneId, assetId);
    if (!original) return undefined;
    const made = await browserThumbnail(await (isFilm ? stillOf(original) : readPicture(original)));
    file = made.file;
    // The next visit and every other device gain from it.
    void store.keepThumbnail(zoneId, assetId, file).catch(() => {});
  }
  if (view) file = await showView(file, view);
  const picture = await createImageBitmap(file);
  const ratio = picture.width / picture.height;
  picture.close();
  return { url: URL.createObjectURL(file), ratio };
}

/** The small copy if it is at hand. */
export const smallAtHand = (assetId: string) => small.get(assetId);

/** The small copy of a photo or a film. Nothing when it can't be reached or shown here. */
export function smallPicture(store: RecordStore, shot: Shot) {
  const key = keyOf(shot);
  const known = small.get(key);
  if (known) return Promise.resolve(known);
  let next = coming.get(key);
  if (!next) {
    next = inTurn(() => load(store, shot))
      .catch(() => undefined)
      .then((picture) => {
        coming.delete(key);
        if (!picture) return undefined;
        small.set(key, picture);
        if (small.size > kept) {
          const [oldest, { url }] = small.entries().next().value!;
          small.delete(oldest);
          // Something may still show it for a moment.
          setTimeout(() => URL.revokeObjectURL(url), 30_000);
        }
        return picture;
      });
    coming.set(key, next);
  }
  return next;
}

/** `null` once it is known that there is none. */
export function useSmall(shot: Shot | undefined): SmallPicture | null | undefined {
  const store = useRecords();
  const id = shot && keyOf(shot);
  const [found, setFound] = useState<{ id: string; picture: SmallPicture | null }>();
  useEffect(() => {
    if (!shot || small.has(id!)) return;
    let current = true;
    void smallPicture(store, shot).then(
      (picture) => current && setFound({ id: id!, picture: picture ?? null }),
    );
    return () => {
      current = false;
    };
    // A record brings a new object with every change. The file stays the same.
  }, [store, id]);
  if (!id) return undefined;
  return small.get(id) ?? (found?.id === id ? found.picture : undefined);
}

/** Originals take megabytes each, so only those around the one that someone looks at stay. */
const originals = new Map<string, Promise<Blob | undefined>>();
export function originalOf(store: RecordStore, shot: Shot) {
  const { zoneId, assetId, view } = shot;
  const key = keyOf(shot);
  const known = originals.get(key);
  if (known) return known;
  const next = store.file(zoneId, assetId).then(async (file) => {
    if (!file) throw Error('file_unavailable');
    if (view) return showView(file, view);
    const type = sniff(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
    return type ? new Blob([file], { type }) : file;
  });
  originals.set(key, next);
  if (originals.size > 5) originals.delete(originals.keys().next().value!);
  next.catch(() => originals.delete(key));
  return next.catch(() => undefined);
}

/** The address of the original, in a format that this browser shows. `null` when it can't. */
export function useOriginal(shot: Shot | undefined): string | null | undefined {
  const store = useRecords();
  const id = shot && keyOf(shot);
  const [found, setFound] = useState<{ id: string; url: string | null }>();
  useEffect(() => {
    if (!shot) return setFound(undefined);
    let current = true;
    let url: string | undefined;
    void originalOf(store, shot)
      .then((file) => (file && !shot.isFilm ? showable(file) : file))
      .catch(() => undefined)
      .then((file) => {
        if (!current) return;
        url = file && URL.createObjectURL(file);
        setFound({ id: id!, url: url ?? null });
      });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [store, id]);
  return found && found.id === id ? found.url : undefined;
}
