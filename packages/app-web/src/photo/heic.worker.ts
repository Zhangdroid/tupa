/// <reference path="./formats.d.ts" />
import libheif from 'libheif-js/libheif-wasm/libheif-bundle.mjs';
import type { HeicReply, HeicRequest } from './readable';

const reply = (message: HeicReply, transfer: Transferable[] = []) =>
  postMessage(message, { transfer });

let heif: ReturnType<typeof libheif> | undefined;

onmessage = async ({ data: { id, file } }: MessageEvent<HeicRequest>) => {
  try {
    heif ??= libheif();
    const images = new heif.HeifDecoder().decode(await file.arrayBuffer());
    // The others are small copies or parts of a live photo.
    const image = images.find((one) => one.is_primary()) ?? images[0];
    if (!image) throw Error('heic_unreadable');
    const [width, height] = [image.get_width(), image.get_height()];
    const picture = new ImageData(width, height);
    await new Promise<void>((resolve, reject) =>
      image.display(picture, (shown) => (shown ? resolve() : reject(Error('heic_unreadable')))),
    );
    for (const one of images) one.free();
    const bitmap = await createImageBitmap(picture);
    reply({ id, bitmap }, [bitmap]);
  } catch {
    reply({ id });
  }
};
