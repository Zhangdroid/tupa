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
/** A chapter that fills this much of a row gets the whole of it. */
const nearlyFull = 0.8;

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

/**
 * Rows that end on both edges, as a wall is hung: every photo keeps its shape. A chapter that needs
 * less than a row shares it with the next one, so that a wide window has no empty half.
 */
export function layOut(chapters: readonly Chapter[], spec: WallSpec): Wall {
  const { width, row, gap, ratioOf, headHeight } = spec;
  const tiles: Tile[] = [];
  const heads: Head[] = [];
  /** Where the row of small chapters stands that is still open. */
  let shelf = { x: 0, y: 0, bottom: 0 };
  let bottom = 0;

  for (const chapter of chapters) {
    const shapes = chapter.photos.map((photo) => calm(ratioOf(photo)));
    const natural = sumOf(shapes) * row + gap * (shapes.length - 1);
    const isSmall = natural < width * nearlyFull;
    const rows = isSmall ? [shapes.length] : breaks(shapes, spec);
    const wide = isSmall ? Math.min(width, Math.max(narrowest, natural)) : width;
    const fits = isSmall && shelf.x > 0 && shelf.x + APART.x + wide <= width;
    const x = fits ? shelf.x + APART.x : 0;
    const top = fits ? shelf.y : bottom && bottom + APART.y;
    heads.push({ chapter, x, y: top, width: wide });
    let y = top + headHeight(chapter, wide);
    let first = 0;
    for (const count of rows) {
      const photos = chapter.photos.slice(first, first + count);
      const ratios = shapes.slice(first, first + count);
      first += count;
      const height = isSmall ? row : (width - gap * (count - 1)) / sumOf(ratios);
      let left = x;
      for (const [at, photo] of photos.entries()) {
        const own = ratios[at]! * height;
        tiles.push({ photo, x: left, y, width: own, height });
        left += own + gap;
      }
      y += height + gap;
    }
    const end = y - gap;
    shelf = { x: isSmall ? x + wide : 0, y: top, bottom: Math.max(fits ? shelf.bottom : 0, end) };
    bottom = shelf.bottom;
  }
  return { tiles, heads, height: bottom };
}

/** What stands between two heights. Thousands of photos are on the wall, and a few on the screen. */
export const between = <T extends { y: number; height?: number }>(
  parts: readonly T[],
  top: number,
  bottom: number,
) => parts.filter(({ y, height = 80 }) => y + height >= top && y <= bottom);
