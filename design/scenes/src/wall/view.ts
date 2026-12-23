import { palette } from '../palettes';
import type { View } from './renderer';

/** Whatever was read before, so that the wall knows it again. */
const known = new Map<string, View>();
const once = (key: string, make: () => View) => {
  const view = known.get(key) ?? make();
  known.set(key, view);
  return view;
};

const isLoaded = (image: HTMLImageElement | null) => image?.complete && image.naturalWidth > 0;

/** Pixels of a side, enough for the largest window. */
const SIDE = 320;
const paint = (draw: (pen: CanvasRenderingContext2D) => void): View => {
  const from = document.createElement('canvas');
  Object.assign(from, { width: SIDE, height: SIDE });
  draw(from.getContext('2d')!);
  return { kind: 'figure', from };
};
const photo = (image: HTMLImageElement) =>
  paint((pen) => {
    pen.arc(SIDE / 2, SIDE / 2, SIDE / 2, 0, Math.PI * 2);
    pen.clip();
    const { naturalWidth: width, naturalHeight: height } = image;
    const side = Math.min(width, height);
    pen.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  });
const face = (text: string, font: string) =>
  paint((pen) => {
    pen.font = `${SIDE * 0.8}px ${font}`;
    pen.textAlign = 'center';
    // For someone who is a letter. A face has its own colors.
    pen.fillStyle = palette.light.glow;
    pen.fillText(text, SIDE / 2, SIDE * 0.8);
    // It stands on the sill, wherever the font puts it.
    const { data } = pen.getImageData(0, 0, SIDE, SIDE);
    let last = data.length - 1;
    while (last > 0 && data[last]! < 128) last -= 4;
    const below = SIDE - 1 - Math.floor(last / 4 / SIDE);
    pen.globalCompositeOperation = 'copy';
    pen.drawImage(pen.canvas, 0, below);
  });

/** What stands in an opening, or lies behind it. The element stays for people without WebGL. */
export function viewIn(opening: Element): View | undefined {
  const outside = opening.querySelector<HTMLImageElement>('img[data-view]');
  if (outside)
    return isLoaded(outside)
      ? once(outside.src, () => ({ kind: 'sight', from: outside }))
      : undefined;
  const avatar = opening.querySelector('.t-avatar');
  if (avatar) {
    const image = avatar.querySelector('img');
    if (image) return isLoaded(image) ? once(image.src, () => photo(image)) : undefined;
    const text = avatar.textContent.trim();
    if (text) return once(text, () => face(text, getComputedStyle(avatar).fontFamily));
  }
  const path = (part: string) => opening.querySelector(`.t-icon ${part}`)?.getAttribute('d');
  const solid = path('.t-solid');
  if (!solid) return undefined;
  const lit = path('.t-lit') ?? '';
  return once(solid, () => ({
    kind: 'thing',
    from: { solid: new Path2D(solid), lit: new Path2D(lit) },
  }));
}
