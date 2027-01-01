import type { Part } from './middle';
import { readPicture } from './readable';

/**
 * How a photo is shown: turned, and a part of it. The file stays as it was, so the way back is always
 * open and nothing gets worse from one change to the next.
 */
export interface View extends Part {
  /** Quarters of a turn to the right. The part is one of the turned picture. */
  turn: 0 | 1 | 2 | 3;
  /** Width over height of what is left. */
  ratio: number;
}

const share = (value: unknown, low: number) =>
  typeof value === 'number' && value >= low && value <= 1 ? value : undefined;
/** Nothing where the record says nothing that makes sense. The whole photo is shown then. */
export function readView(value: unknown): View | undefined {
  const kept = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const turn = ([0, 1, 2, 3] as const).find((one) => one === kept.turn);
  const [x, y] = [share(kept.x, 0), share(kept.y, 0)];
  const [width, height] = [share(kept.width, 0.01), share(kept.height, 0.01)];
  const { ratio } = kept;
  if (turn === undefined || typeof ratio !== 'number' || !(ratio > 0)) return undefined;
  if (x === undefined || y === undefined || !width || !height) return undefined;
  if (x + width > 1.001 || y + height > 1.001) return undefined;
  return { turn, x, y, width, height, ratio };
}
/** Tells two views of one file apart. */
export const viewKey = (view: View | undefined) =>
  view ? ` ${[view.turn, view.x, view.y, view.width, view.height].join(' ')}` : '';

/** Draws a picture as it is to be shown. The long side has at most `longest` pixels. */
export async function drawView(
  picture: ImageBitmap,
  { turn, x, y, width, height }: Omit<View, 'ratio'>,
  longest = Infinity,
) {
  const isAcross = turn % 2 === 1;
  const [wide, high] = isAcross ? [picture.height, picture.width] : [picture.width, picture.height];
  const [w, h] = [wide * width, high * height];
  const scale = Math.min(1, longest / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.scale(canvas.width / w, canvas.height / h);
  context.translate(wide / 2 - wide * x, high / 2 - high * y);
  context.rotate((turn * Math.PI) / 2);
  context.drawImage(picture, -picture.width / 2, -picture.height / 2);
  picture.close();
  const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
  if (!file) throw Error('photo_not_made');
  return { file, width: canvas.width, height: canvas.height };
}
export const showView = async (file: Blob, view: View | undefined) =>
  view ? (await drawView(await readPicture(file), view)).file : file;
