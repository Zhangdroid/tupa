import type { Point } from './weather';

/** Between two points of the earth, in kilometers. */
export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const half = (x: number) => Math.sin(x / 2) ** 2;
  const h =
    half((b.latitude - a.latitude) * rad) +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      half((b.longitude - a.longitude) * rad);
  return 12_742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
