/* The apps in the wall of windows, in the order of `names` in content.ts. Icons: Phosphor, MIT. */
const files = import.meta.glob<string>(
  '../../../../node_modules/@phosphor-icons/core/assets/fill/{airplane-tilt,calendar-dots,envelope-simple,image,piggy-bank,barbell,books,notebook,cooking-pot,music-notes,film-slate,coat-hanger,potted-plant,cat,moon-stars,pill,sneaker-move,bicycle,piano-keys,paint-brush,hourglass,key,package,steering-wheel,coffee,wine,cake,baby-carriage,gift,cloud-moon}-fill.svg',
  { query: '?raw', import: 'default', eager: true },
);
const APPS =
  'airplane-tilt calendar-dots envelope-simple image piggy-bank barbell books notebook cooking-pot music-notes film-slate coat-hanger potted-plant cat moon-stars pill sneaker-move bicycle piano-keys paint-brush hourglass key package steering-wheel coffee wine cake baby-carriage gift cloud-moon'.split(
    ' ',
  );
export const SHEET = 6;
const SIZE = 192;

/** Draws every icon in white, six across. */
export const drawIcons = () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SHEET * SIZE;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  const small = document.createElement('canvas');
  small.width = small.height = 256;
  const probe = small.getContext('2d', { willReadFrequently: true })!;
  APPS.forEach((name, i) => {
    const svg = Object.entries(files).find(([path]) => path.endsWith(`/${name}-fill.svg`))![1];
    /* Every shape stands on the sill, so measure where its ink really ends. */
    const paths = [...svg.matchAll(/ d="([^"]+)"/g)].map(([, d]) => new Path2D(d));
    probe.clearRect(0, 0, 256, 256);
    for (const path of paths) probe.fill(path);
    const ink = probe.getImageData(0, 0, 256, 256).data;
    let [left, right, top, bottom] = [256, 0, 256, 0];
    for (let k = 0; k < 256 * 256; k++) {
      if (ink[k * 4 + 3]! < 128) continue;
      const [x, y] = [k % 256, k >> 8];
      [left, right] = [Math.min(left, x), Math.max(right, x)];
      [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
    }
    const scale = Math.min((SIZE * 0.8) / (right - left), (SIZE * 0.66) / (bottom - top));
    c.setTransform(
      scale,
      0,
      0,
      scale,
      ((i % SHEET) + 0.5) * SIZE - ((left + right) / 2) * scale,
      (Math.floor(i / SHEET) + 1) * SIZE - 2 - bottom * scale,
    );
    for (const path of paths) c.fill(path);
  });
  return canvas;
};
