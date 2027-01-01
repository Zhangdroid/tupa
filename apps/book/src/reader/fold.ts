/** A point on the page, in pixels from its upper left corner. */
export type Point = readonly [x: number, y: number];

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const along = (from: Point, way: Point, by: number): Point => [
  from[0] + way[0] * by,
  from[1] + way[1] * by,
];

/** The part of a shape that lies on the side of a line that `way` points to. */
function half(shape: readonly Point[], on: Point, way: Point) {
  const found: Point[] = [];
  shape.forEach((point, at) => {
    const next = shape[(at + 1) % shape.length]!;
    const [a, b] = [dot(minus(point, on), way), dot(minus(next, on), way)];
    if (a >= 0) found.push(point);
    if (a > 0 !== b > 0 && a !== b) found.push(along(point, minus(next, point), a / (a - b)));
  });
  return found;
}

export interface Fold {
  /** What still lies flat. */
  kept: Point[];
  /** The back of the part that is lifted, as it lies over the page. */
  flap: Point[];
  /** A point on the fold, and the way from it to the side that was uncovered. */
  on: Point;
  way: Point;
  /** The outer edge of the lifted part, and the way from it to the page below. */
  edge: Point;
  out: Point;
}

/**
 * A page of paper whose corner was taken to another place. It is bound at the left, so the corner
 * can never be further from there than the page is wide.
 */
export function foldAt(width: number, height: number, top: boolean, to: Point): Fold | undefined {
  const corner: Point = [width, top ? 0 : height];
  let place = to;
  const hold = (bound: Point, reach: number) => {
    const way = minus(place, bound);
    const far = Math.hypot(...way);
    if (far > reach) place = along(bound, way, reach / far);
  };
  hold([0, height - corner[1]], Math.hypot(width, height));
  hold([0, corner[1]], width);
  const way = minus(corner, place);
  const far = Math.hypot(...way);
  if (far < 1) return undefined;
  const unit: Point = [way[0] / far, way[1] / far];
  const on = along(place, way, 0.5);
  const page: Point[] = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const mirror = (point: Point) => along(point, unit, -2 * dot(minus(point, on), unit));
  const out = 2 * unit[0];
  return {
    kept: half(page, on, [-unit[0], -unit[1]]),
    flap: half(page, on, unit).map(mirror),
    ...{ on, way: unit, edge: place },
    // The right edge of the page points to the right, and is mirrored with it.
    out: [1 - out * unit[0], -out * unit[1]],
  };
}

export const polygon = (points: readonly Point[], dx = 0, dy = 0) =>
  `polygon(${points.map(([x, y]) => `${(x + dx).toFixed(1)}px ${(y + dy).toFixed(1)}px`).join(',')})`;

/**
 * A gradient across a line, for a box of this size. CSS counts from a corner of the box that depends
 * on the angle, so the line has to be found again from there.
 */
export function shadeFrom(
  [width, height]: Point,
  on: Point,
  way: Point,
  stops: readonly (readonly [color: string, at: number])[],
) {
  const length = Math.abs(width * way[0]) + Math.abs(height * way[1]);
  const start = length / 2 + dot(minus(on, [width / 2, height / 2]), way);
  const angle = (Math.atan2(way[0], -way[1]) * 180) / Math.PI;
  return `linear-gradient(${angle.toFixed(2)}deg, ${stops
    .map(([color, at]) => `${color} ${(start + at).toFixed(1)}px`)
    .join(', ')})`;
}
