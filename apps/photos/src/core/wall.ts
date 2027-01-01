import type { Chapter } from './chapters';
import type { Photo } from './model';

export interface Tile {
  photo: Photo;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Head {
  chapter: Chapter;
  x: number;
  y: number;
  width: number;
}
export interface Wall {
  tiles: Tile[];
  heads: Head[];
  height: number;
}
export interface WallSpec {
  /** Of the page, in pixels. */
  width: number;
  /** How tall a row should be. A full one ends up a little lower or taller. */
  row: number;
  gap: number;
  ratioOf: (photo: Photo) => number;
  /** How much taller than asked a row may get, so that a few photos fill it. */
  stretch: number;
  /** How tall the words over a chapter are at this width, with the room below them. */
  headHeight: (chapter: Chapter, width: number) => number;
}

/** A panorama would leave no room for its neighbors, and a receipt no room below it. */
const calm = (ratio: number) => Math.min(2.4, Math.max(0.56, ratio));
/** Room between two chapters, beside each other and below. */
const APART = { x: 28, y: 40 };
/** The words over a single upright photo need more than its width. */
const narrowest = 190;

const sumOf = (numbers: readonly number[]) => numbers.reduce((sum, one) => sum + one, 0);
/** Chapters share a row while it stays taller than this part of what was asked. */
const squeeze = 0.7;

/**
 * How many photos each row holds, so that every row ends on both edges and all are about as tall as
 * asked. Row by row from the top, the last one would often hold a single photo beside an empty wall.
 */
function breaks(shapes: readonly number[], { width, row, gap }: WallSpec): number[] {
  /** The best way to hang the photos up to each one, and how many its last row holds. */
  const best = [{ cost: 0, count: 0 }];
  for (let end = 1; end <= shapes.length; end++) {
    let choice = { cost: Infinity, count: 1 };
    let sum = 0;
    for (let count = 1; count <= end; count++) {
      sum += shapes[end - count]!;
      const height = (width - gap * (count - 1)) / sum;
      const cost = best[end - count]!.cost + Math.log(height / row) ** 2;
      if (cost < choice.cost) choice = { cost, count };
      // Every further photo only makes the row lower.
      if (height < row / 2) break;
    }
    best.push(choice);
  }
  const counts: number[] = [];
  for (let end = shapes.length; end > 0; end -= best[end]!.count) counts.unshift(best[end]!.count);
  return counts;
}

/** One or more whole chapters beside each other. */
interface Shelf {
  chapters: Chapter[];
  shapes: number[][];
}
/** How wide each chapter gets at this height, and all of them with the room between them. */
function measure({ shapes }: Shelf, height: number, { width, gap }: WallSpec) {
  const wide = shapes.map((own) =>
    Math.max(Math.min(narrowest, width), sumOf(own) * height + gap * (own.length - 1)),
  );
  return { wide, all: sumOf(wide) + APART.x * (wide.length - 1) };
}
/** The height at which the photos of a shelf end on the right edge, if they can. */
function heightOf(shelf: Shelf, spec: WallSpec) {
  const most = spec.row * spec.stretch;
  // A row that ends just before the edge looks like a mistake, so it may grow a little more.
  let [low, high] = [0, most * 1.2];
  if (measure(shelf, high, spec).all < spec.width) return most;
  for (let step = 0; step < 20; step++) {
    const middle = (low + high) / 2;
    if (measure(shelf, middle, spec).all <= spec.width) low = middle;
    else high = middle;
  }
  return low;
}

/**
 * Rows that end on both edges, as a wall is hung: every photo keeps its shape. Chapters that need
 * less than a row share one with their neighbors, a little lower or taller, so that a month with a
 * single photo leaves no empty half.
 */
export function layOut(chapters: readonly Chapter[], spec: WallSpec): Wall {
  const { width, row, gap, ratioOf, headHeight } = spec;
  const tiles: Tile[] = [];
  const heads: Head[] = [];
  let bottom = 0;

  /** `isWhole` is a single chapter with rows of its own. */
  const hang = (shelf: Shelf, isWhole = false) => {
    const top = bottom && bottom + APART.y;
    const height = isWhole ? 0 : heightOf(shelf, spec);
    const { wide } = measure(shelf, height, spec);
    if (isWhole) wide[0] = width;
    // The photos of one row begin at one height, however long the names above them are.
    const words = Math.max(...shelf.chapters.map((chapter, at) => headHeight(chapter, wide[at]!)));
    let x = 0;
    for (const [at, chapter] of shelf.chapters.entries()) {
      const shapes = shelf.shapes[at]!;
      heads.push({ chapter, x, y: top, width: wide[at]! });
      let y = top + words;
      let first = 0;
      for (const count of isWhole ? breaks(shapes, spec) : [shapes.length]) {
        const ratios = shapes.slice(first, first + count);
        const tall = isWhole ? (width - gap * (count - 1)) / sumOf(ratios) : height;
        let left = x;
        for (const ratio of ratios) {
          const photo = chapter.photos[first++]!;
          tiles.push({ photo, x: left, y, width: ratio * tall, height: tall });
          left += ratio * tall + gap;
        }
        y += tall + gap;
      }
      bottom = Math.max(bottom, y - gap);
      x += wide[at]! + APART.x;
    }
  };
  const fits = (shelf: Shelf) => measure(shelf, row * squeeze, spec).all <= width;

  let open: Shelf | undefined;
  for (const chapter of chapters) {
    const shapes = chapter.photos.map((photo) => calm(ratioOf(photo)));
    const own: Shelf = { chapters: [chapter], shapes: [shapes] };
    const joined = open && {
      chapters: [...open.chapters, chapter],
      shapes: [...open.shapes, shapes],
    };
    if (joined && fits(joined)) {
      open = joined;
      continue;
    }
    if (open) hang(open);
    open = fits(own) ? own : undefined;
    if (!open) hang(own, true);
  }
  if (open) hang(open);
  return { tiles, heads, height: bottom };
}

/** What stands between two heights. Thousands of photos are on the wall, and a few on the screen. */
export const between = <T extends { y: number; height?: number }>(
  parts: readonly T[],
  top: number,
  bottom: number,
) => parts.filter(({ y, height = 80 }) => y + height >= top && y <= bottom);
