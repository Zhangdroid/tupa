import { icons } from '@tupa/controls';

/** The apps in the wall of windows, in the order of `names` in content.ts. */
const APPS = [
  'suitcase', 'calendar', 'mail', 'photo', 'coin', 'kettlebell', 'books', 'notebook', 'pot', 'music',
  'film', 'shirt', 'plant', 'cat', 'night', 'medicine', 'shoe', 'bicycle', 'piano', 'palette',
  'hourglass', 'lock', 'parcel', 'car', 'cup', 'wine', 'cake', 'pram', 'gift', 'weather',
] as const; // prettier-ignore
export const SHEET = 6;
const SIZE = 192;
/** This much of the grid of 24 fits in a cell. Things stand on the line at 20.25. */
const SPAN = 21;
const GROUND = 20.25;

/** Draws every icon, six across: the thing in red, its light in green. */
export const drawIcons = () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SHEET * SIZE;
  const c = canvas.getContext('2d')!;
  c.fillRect(0, 0, canvas.width, canvas.height);
  const scale = SIZE / SPAN;
  APPS.forEach((name, i) => {
    const [x, y] = [(i % SHEET) * SIZE, Math.floor(i / SHEET) * SIZE];
    c.setTransform(scale, 0, 0, scale, x + SIZE / 2 - 12 * scale, y + SIZE - 1 - GROUND * scale);
    c.fillStyle = '#f00';
    c.fill(new Path2D(icons[name].solid));
    c.fillStyle = '#0f0';
    c.fill(new Path2D(icons[name].lit));
  });
  return canvas;
};
