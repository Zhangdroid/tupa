/** Something with a solid part and a lit one, on a grid of 24 by 24, as the icons are drawn. */
export interface Shape {
  solid: Path2D;
  lit: Path2D;
}

/** Pixels of a side. A window is rarely wider than 60 points. */
const SIDE = 160;
/** How far in from its edge a shape gets thicker, in units of the grid. */
const ROUND = 2.2;

/** How far each pixel lies inside, in pixels, by walking over the picture twice. */
export function depths(inside: Uint8Array, side: number) {
  const far = Float32Array.from(inside, (value) => (value ? 1e3 : 0));
  const reach = (at: number, other: number, step: number) => {
    if (far[other]! + step < far[at]!) far[at] = far[other]! + step;
  };
  for (let y = 1; y < side - 1; y++)
    for (let x = 1; x < side - 1; x++) {
      const at = y * side + x;
      reach(at, at - 1, 1);
      reach(at, at - side, 1);
      reach(at, at - side - 1, Math.SQRT2);
      reach(at, at - side + 1, Math.SQRT2);
    }
  for (let y = side - 2; y > 0; y--)
    for (let x = side - 2; x > 0; x--) {
      const at = y * side + x;
      reach(at, at + 1, 1);
      reach(at, at + side, 1);
      reach(at, at + side + 1, Math.SQRT2);
      reach(at, at + side - 1, Math.SQRT2);
    }
  return far;
}

/**
 * A picture for the shader: red says how thick the thing is, green where its light comes through and
 * blue where it is at all.
 */
export function relief({ solid, lit }: Shape) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: SIDE, height: SIDE });
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.scale(SIDE / 24, SIDE / 24);
  pen.fill(solid);
  const body = pen.getImageData(0, 0, SIDE, SIDE);
  pen.clearRect(0, 0, 24, 24);
  pen.fill(lit);
  const light = pen.getImageData(0, 0, SIDE, SIDE).data;
  const { data } = body;
  const far = depths(
    Uint8Array.from({ length: SIDE * SIDE }, (_, at) => Number(data[at * 4 + 3]! > 127)),
    SIDE,
  );
  for (let at = 0; at < SIDE * SIDE; at++) {
    const near = Math.min(1, (far[at]! * 24) / SIDE / ROUND);
    data[at * 4 + 2] = data[at * 4 + 3]!;
    data[at * 4] = 255 * Math.sqrt(1 - (1 - near) ** 2);
    data[at * 4 + 1] = light[at * 4 + 3]!;
    data[at * 4 + 3] = 255;
  }
  pen.putImageData(body, 0, 0);
  return canvas;
}
