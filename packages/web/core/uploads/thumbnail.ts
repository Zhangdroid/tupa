import { thumbnailLimit } from '@tupa/schemas/thumbnails';
import type { TupaClient } from '@tupa/sdk';
import { browserThumbnail } from '@tupa/sdk/browser-thumbnail';
import { stillOf } from '../photos/film';
import { readPicture } from '../photos/readable';

/** Makes the small copy of a photo that was just sent, while the original is still at hand. */
export async function sendThumbnail(
  client: TupaClient,
  zoneId: string,
  hash: string,
  photo: Blob,
  video = false,
) {
  if (!video && photo.size <= thumbnailLimit) return;
  const { file } = await browserThumbnail(await (video ? stillOf(photo) : readPicture(photo)));
  if (file.size >= photo.size) return;
  await client.putThumbnail(zoneId, hash, file);
}
