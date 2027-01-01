export interface HeicRequest {
  id: number;
  file: Blob;
}
/** Without a bitmap the file could not be read. */
export interface HeicReply {
  id: number;
  bitmap?: ImageBitmap;
}

/** The format of iPhone photos, told by the first bytes. Only Safari reads it by itself. */
export const isHeic = (head: Uint8Array) =>
  /^....ftyp(hei[cxms]|hev[cxms]|mif1|msf1)/s.test(String.fromCharCode(...head.subarray(0, 12)));

/** Every decoded photo takes about 50 MB there, so the memory goes back when nobody needs it. */
const idle = 20_000;
let worker: Worker | undefined;
let resting: ReturnType<typeof setTimeout> | undefined;
let count = 0;
const waiting = new Map<number, (bitmap: ImageBitmap | undefined) => void>();

function decodeHeic(file: Blob) {
  clearTimeout(resting);
  if (!worker) {
    worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, bitmap } }: MessageEvent<HeicReply>) => {
      waiting.get(id)?.(bitmap);
      waiting.delete(id);
      if (!waiting.size) resting = setTimeout(stop, idle);
    };
    worker.onerror = stop;
  }
  const id = count++;
  return new Promise<ImageBitmap>((resolve, reject) => {
    waiting.set(id, (bitmap) => (bitmap ? resolve(bitmap) : reject(Error('heic_unreadable'))));
    worker!.postMessage({ id, file } satisfies HeicRequest);
  });
}
function stop() {
  worker?.terminate();
  worker = undefined;
  for (const answer of waiting.values()) answer(undefined);
  waiting.clear();
}

/**
 * A picture with the right side up, also from an iPhone. The decoder for HEIC is about 2 MB. It
 * loads from this server, and only in a browser that needs it.
 */
export async function readPicture(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (error) {
    if (!isHeic(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) throw error;
    return decodeHeic(file);
  }
}

/** The same picture in a format that this browser shows in an `<img>`. */
export async function showable(file: Blob): Promise<Blob> {
  if (!isHeic(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) return file;
  const picture = await readPicture(file);
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext('2d')!.drawImage(picture, 0, 0);
  picture.close();
  const shown = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
  if (!shown) throw Error('photo_not_made');
  return shown;
}
