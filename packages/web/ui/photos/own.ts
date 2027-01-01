import { useEffect, useState } from 'react';
import { useRecords, type RecordStore } from '../../core/records';
import type { WorldPhoto } from '@tupa/schemas/world';
import type { Part } from '../../core/photos/middle';
import { readPicture } from '../../core/photos/readable';

/** What a record keeps about its own picture. The file itself is named in its `assetId`. */
export interface Cover {
  width: number;
  height: number;
  /** Stands in while the picture loads. */
  color: string;
}
/** A picture that belongs to the person, not to a photo service. */
export interface OwnPhoto extends Cover {
  id: string;
  /** The address in this browser. Missing until the file was read. */
  url: string | undefined;
  read: () => Promise<string>;
}
export type AnyPhoto = WorldPhoto | OwnPhoto;
export const isOwn = (photo: AnyPhoto): photo is OwnPhoto => 'read' in photo;

/** Wide enough for a large screen, and small enough to send over a phone network. */
const widest = 2400;

/** Makes a picture fit to keep. Drawing it again also drops where and when it was taken. */
export const preparePicture = async (file: Blob, longest = widest, part = whole) =>
  draw(await readPicture(file), longest, part);

/**
 * The middle of a picture as a square, for the photos of many contacts at once. Whoever chooses one
 * photo cuts out the face in `CropSheet`.
 */
export async function prepareFace(file: Blob) {
  const picture = await readPicture(file);
  const side = Math.min(picture.width, picture.height);
  const [x, y] = [(picture.width - side) / 2, (picture.height - side) / 2];
  const middle = await createImageBitmap(picture, x, y, side, side);
  picture.close();
  return (await draw(middle, 384, whole)).file;
}

const whole: Part = { x: 0, y: 0, width: 1, height: 1 };

async function draw(
  picture: ImageBitmap,
  longest: number,
  part: Part,
): Promise<{ file: Blob; cover: Cover }> {
  const [wide, high] = [picture.width * part.width, picture.height * part.height];
  const scale = Math.min(1, longest / Math.max(wide, high));
  const canvas = document.createElement('canvas');
  const width = (canvas.width = Math.max(1, Math.round(wide * scale)));
  const height = (canvas.height = Math.max(1, Math.round(high * scale)));
  const context = canvas.getContext('2d')!;
  // JPEG has no transparency and would show black.
  context.fillStyle = '#fff'; // design: the paper under a transparent picture
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  const [left, top] = [picture.width * part.x, picture.height * part.y];
  context.drawImage(picture, left, top, wide, high, 0, 0, width, height);
  picture.close();
  const dot = document.createElement('canvas');
  dot.width = dot.height = 1;
  const average = dot.getContext('2d')!;
  average.imageSmoothingQuality = 'high';
  average.drawImage(canvas, 0, 0, 1, 1);
  const rgb = [...average.getImageData(0, 0, 1, 1).data].slice(0, 3);
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.84));
  if (!jpeg) throw Error('photo_not_made');
  return {
    file: jpeg,
    cover: {
      width,
      height,
      color: `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`,
    },
  };
}

const addresses = new Map<string, string>();
const reading = new Map<string, Promise<string>>();
function read(store: RecordStore, zoneId: string, assetId: string) {
  const running = reading.get(assetId);
  if (running) return running;
  const next = store.file(zoneId, assetId).then((file) => {
    if (!file) throw Error('file_unavailable');
    const url = URL.createObjectURL(file);
    addresses.set(assetId, url);
    return url;
  });
  reading.set(assetId, next);
  // Without a connection it is tried again the next time.
  next.catch(() => reading.delete(assetId));
  return next;
}

/** The address of a file that a record names in `assetId`, once it was read. */
export function useFile(zoneId: string | undefined, assetId: string | undefined) {
  const store = useRecords();
  const [, show] = useState(0);
  const known = assetId && addresses.get(assetId);
  useEffect(() => {
    if (!zoneId || !assetId || known) return;
    let current = true;
    read(store, zoneId, assetId).then(
      () => current && show((n) => n + 1),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [store, zoneId, assetId, known]);
  return known || undefined;
}

/** The own picture of a record, for everything here that takes a photo. */
export function useOwnPhoto(
  zoneId: string | undefined,
  assetId: string | undefined,
  cover: Cover | undefined,
): OwnPhoto | undefined {
  const store = useRecords();
  const url = useFile(zoneId, cover && assetId);
  if (!zoneId || !assetId || !cover) return undefined;
  return { ...cover, id: assetId, url, read: () => read(store, zoneId, assetId) };
}

/** A picture that was just chosen and is not kept yet. */
export function draftPhoto({ file, cover }: { file: Blob; cover: Cover }): OwnPhoto {
  const url = URL.createObjectURL(file);
  return { ...cover, id: url, url, read: async () => url };
}
