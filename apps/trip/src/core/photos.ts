import type { Payload } from '@tupa/schemas';
import type { WorldPhoto } from '@tupa/schemas/world';

/** The best match that also fills a wide window. A tall screen can cut any photo to size. */
export const widest = (photos: readonly WorldPhoto[]) =>
  photos.find((photo) => photo.width >= photo.height) ?? photos[0];

/** What a trip stores for its looks. */
export const withPhoto = (photo: WorldPhoto, scene: string) =>
  JSON.parse(JSON.stringify({ photo, scene })) as Payload;
