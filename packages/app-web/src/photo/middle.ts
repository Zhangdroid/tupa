/** A point of a picture, as parts of its width and height. */
export interface Point {
  x: number;
  y: number;
}
export interface Part extends Point {
  width: number;
  height: number;
}
/** Closer to an edge, too little of the picture would be left. */
const edge = 0.2;
const between = (value: number) => Math.min(1 - edge, Math.max(edge, value));

/**
 * The largest part of a picture that has this point in its middle, in parts of the picture. Every
 * screen cuts a picture around its middle, a phone more at the sides and a computer more above and
 * below, so the point is in sight on all of them. `Middle.swift` and `Middle.kt` do the same.
 */
export function partAround(point: Point): Part {
  const [x, y] = [between(point.x), between(point.y)];
  const [w, h] = [Math.min(x, 1 - x), Math.min(y, 1 - y)];
  return { x: x - w, y: y - h, width: 2 * w, height: 2 * h };
}

/** Where a picture stands in a window that shows only this part of it, both in the same unit. */
export function placed(part: Part, picture: { width: number; height: number }, ratio: number) {
  // The window is one high and `ratio` wide.
  const [width, height] = [part.width * picture.width, part.height * picture.height];
  const scale = Math.max(ratio / width, 1 / height);
  return {
    width: (picture.width * scale) / ratio,
    height: picture.height * scale,
    left: 0.5 - ((part.x + part.width / 2) * picture.width * scale) / ratio,
    top: 0.5 - (part.y + part.height / 2) * picture.height * scale,
  };
}
