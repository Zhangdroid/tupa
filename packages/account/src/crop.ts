/** Which square of a picture to keep. `x` and `y` are its middle, as parts of the picture. */
export interface Crop {
  x: number;
  y: number;
  /** 1 is the largest square that fits. */
  zoom: number;
}
export interface Size {
  width: number;
  height: number;
}
export const maxZoom = 4;
/** Faces are above the middle of a tall picture. */
export const firstCrop = ({ width, height }: Size): Crop =>
  inside({ x: 0.5, y: 0.4, zoom: 1 }, { width, height });

/** The side of the square, in pixels of the picture. */
export const sideOf = ({ width, height }: Size, { zoom }: Crop) => Math.min(width, height) / zoom;

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The nearest square that does not reach over an edge. */
export function inside(crop: Crop, size: Size): Crop {
  const zoom = between(crop.zoom, 1, maxZoom);
  const half = sideOf(size, { ...crop, zoom }) / 2;
  const [w, h] = [half / size.width, half / size.height];
  return { x: between(crop.x, w, 1 - w), y: between(crop.y, h, 1 - h), zoom };
}

/** Moves the picture under the frame. The distance is in parts of the frame. */
export const move = (crop: Crop, size: Size, right: number, down: number) => {
  const side = sideOf(size, crop);
  return inside(
    { ...crop, x: crop.x - (right * side) / size.width, y: crop.y - (down * side) / size.height },
    size,
  );
};
