import { originalOf } from '@tupa/app-web/photo/small';
import type { RecordStore } from '@tupa/app-web/records';
import { saveFile } from '@tupa/app-web/save-file';
import { zip } from '@tupa/sdk/zip';
import type { Photo } from '../core/model';
import { fileNames } from '../core/names';

/** The files, with names that say what they are. Those that can't be reached are missing. */
async function originals(store: RecordStore, photos: readonly Photo[]) {
  const found: { photo: Photo; file: Blob }[] = [];
  // One after another, or a hundred films would come at once.
  for (const photo of photos) {
    const file = await originalOf(store, photo);
    if (file) found.push({ photo, file });
  }
  const names = fileNames(found.map(({ photo, file }) => ({ photo, type: file.type })));
  return found.map(({ file }, at) => new File([file], names[at]!, { type: file.type }));
}

/** Saves the originals: one as it is, several in one ZIP file. Returns how many could not be read. */
export async function saveFiles(store: RecordStore, photos: readonly Photo[], name: string) {
  if (photos.length === 1 && photos[0]!.isFilm && store.assetLink) {
    const photo = photos[0]!;
    const url = await store.assetLink(photo.zoneId, photo.assetId).catch(() => undefined);
    if (!url) return 1;
    const link = document.createElement('a');
    link.href = url;
    link.download = fileNames([{ photo, type: photo.mime ?? 'video/mp4' }])[0]!;
    link.rel = 'noreferrer';
    link.click();
    return 0;
  }
  const files = await originals(
    store,
    photos.map((photo) => ({ ...photo, view: undefined })),
  );
  if (files.length === 1) saveFile(files[0]!, files[0]!.name);
  else if (files.length) {
    const entries = [];
    for (const file of files) entries.push({ name: file.name, data: await file.arrayBuffer() });
    saveFile(zip(entries), `${name}.zip`);
  }
  return photos.length - files.length;
}

/** Some browsers on a computer share links only. There the button is missing, and saving is left. */
export const canShare = () => {
  const file = new File([''], 'a.jpg', { type: 'image/jpeg' });
  return typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [file] });
};

/**
 * Hands the photos, as they are shown here, to the share menu of the device. A browser opens it only shortly after a tap,
 * so `late` gets the files when fetching them took longer, for a second tap.
 */
export async function shareFiles(
  store: RecordStore,
  photos: readonly Photo[],
  late: (files: File[]) => void,
) {
  const files = await originals(store, photos);
  if (files.length && !(await handOver(files))) late(files);
  return photos.length - files.length;
}

/** False when the browser wants another tap first. */
export async function handOver(files: File[]) {
  try {
    await navigator.share({ files });
  } catch (error) {
    // Closing the menu is an answer too.
    if (error instanceof DOMException && error.name === 'AbortError') return true;
    if (error instanceof DOMException && error.name === 'NotAllowedError') return false;
    throw error;
  }
  return true;
}
