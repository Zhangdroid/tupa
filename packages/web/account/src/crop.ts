/** Which part of a picture to keep. `x` and `y` are its middle, as parts of the picture. */
export interface Crop {
  x: number;
  y: number;
  /** 1 is the largest part of its shape that fits. */
  zoom: number;
}
export interface Size {
  width: number;
  height: number;
}
export const maxZoom = 4;
/** Faces are above the middle of a tall picture. `ratio` is width over height of the part. */
export const firstCrop = (size: Size, ratio = 1): Crop =>
  inside({ x: 0.5, y: 0.4, zoom: 1 }, size, ratio);

/** The part in pixels of the picture. */
export function partOf({ width, height }: Size, { zoom }: Crop, ratio = 1): Size {
  const wide = Math.min(width, height * ratio) / zoom;
  return { width: wide, height: wide / ratio };
}

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The nearest part that does not reach over an edge. */
export function inside(crop: Crop, size: Size, ratio = 1): Crop {
  const zoom = between(crop.zoom, 1, maxZoom);
  const part = partOf(size, { ...crop, zoom }, ratio);
  const [w, h] = [part.width / 2 / size.width, part.height / 2 / size.height];
  return { x: between(crop.x, w, 1 - w), y: between(crop.y, h, 1 - h), zoom };
}

/** Moves the picture under the frame. The distance is in parts of the frame. */
export const move = (crop: Crop, size: Size, right: number, down: number, ratio = 1) => {
  const part = partOf(size, crop, ratio);
  return inside(
    {
      ...crop,
      x: crop.x - (right * part.width) / size.width,
      y: crop.y - (down * part.height) / size.height,
    },
    size,
    ratio,
  );
};
