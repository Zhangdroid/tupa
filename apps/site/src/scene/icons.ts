/* The apps in the wall of windows, in the order of `names` in content.ts. Icons: Phosphor, MIT. */
const files = import.meta.glob<string>(
  '../../../../node_modules/@phosphor-icons/core/assets/fill/{airplane-tilt,calendar-dots,envelope-simple,image,piggy-bank,barbell,books,notebook,cooking-pot,music-notes,film-slate,coat-hanger,potted-plant,cat,moon-stars,pill,sneaker-move,bicycle,piano-keys,paint-brush,hourglass,key,package,steering-wheel,coffee,wine,cake,baby-carriage,gift,cloud-moon,vinyl-record,bird,fish,umbrella,tent,camera}-fill.svg',
  { query: '?raw', import: 'default', eager: true },
);
const APPS =
  'airplane-tilt calendar-dots envelope-simple image piggy-bank barbell books notebook cooking-pot music-notes film-slate coat-hanger potted-plant cat moon-stars pill sneaker-move bicycle piano-keys paint-brush hourglass key package steering-wheel coffee wine cake baby-carriage gift cloud-moon vinyl-record bird fish umbrella tent camera'.split(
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
  APPS.forEach((name, i) => {
    const svg = Object.entries(files).find(([path]) => path.endsWith(`/${name}-fill.svg`))![1];
    c.save();
    c.translate((i % SHEET) * SIZE, Math.floor(i / SHEET) * SIZE);
    /* The margin keeps neighbors apart in the small copies of the picture. */
    c.translate(SIZE * 0.12, SIZE * 0.12);
    c.scale((SIZE * 0.76) / 256, (SIZE * 0.76) / 256);
    for (const [, d] of svg.matchAll(/ d="([^"]+)"/g)) c.fill(new Path2D(d));
    c.restore();
  });
  return canvas;
};
