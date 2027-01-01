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

/** The scenes in `packages/design/scenes/views`, one for each icon that has been in a window. */
const scenes = import.meta.glob<string>('../../views/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});
const loading = new Map<string, HTMLImageElement>();
const scene = (name: string, onReady: () => void): View | undefined => {
  const drawing = scenes[`../../views/${name}.svg`];
  if (!drawing) return undefined;
  const image = loading.get(name) ?? new Image();
  if (!loading.has(name)) {
    loading.set(name, image);
    image.src = `data:image/svg+xml,${encodeURIComponent(drawing)}`;
  }
  if (isLoaded(image)) return once(name, () => ({ kind: 'sight', from: image }));
  image.addEventListener('load', onReady, { once: true });
  return undefined;
};

/** What one sees in an opening. `onReady` is called when a picture for it has arrived. */
export function viewIn(opening: Element, onReady: () => void): View | undefined {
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
  const icon = opening.querySelector<SVGElement>('.t-icon');
  return icon?.dataset.icon ? scene(icon.dataset.icon, onReady) : undefined;
}
