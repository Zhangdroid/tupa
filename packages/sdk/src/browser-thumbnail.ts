import { thumbnailLimit } from '@tupa/schemas/thumbnails';

/** The short side, so that a square of 160 points stays sharp on a phone. */
const edge = 320;
/** A panorama keeps its shape up to here. */
const longest = 960;

/**
 * A small copy of a picture, made in this browser. It has the right side up and carries nothing
 * else of the original, such as the place. It fails when the browser cannot read the format. A
 * bitmap is closed afterwards.
 */
export async function browserThumbnail(
  picture: Blob | ImageBitmap,
): Promise<{ file: Blob; ratio: number }> {
  const image =
    picture instanceof Blob
      ? await createImageBitmap(picture, { imageOrientation: 'from-image' })
      : picture;
  const { width, height } = image;
  const scale = Math.min(1, edge / Math.min(width, height), longest / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
  for (const quality of [0.8, 0.6, 0.4]) {
    let file = await encode('image/webp', quality);
    if (file && file.type !== 'image/webp') {
      // Safari cannot write WebP and hands out a large PNG. JPEG would show clear parts in black.
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      file = await encode('image/jpeg', quality);
    }
    if (file && file.size <= thumbnailLimit) return { file, ratio: width / height };
  }
  throw Error('thumbnail_not_made');
}
