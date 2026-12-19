// Unique ids for the gradients and clip paths of inline SVG drawings, so two
// drawings on one page never share one.

let next = 0;

export function uniqueId(prefix: string): string {
  next += 1;
  return `${prefix}${next}`;
}
