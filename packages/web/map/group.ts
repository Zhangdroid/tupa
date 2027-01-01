import { distance, type Point } from '../core/world';

/** Signs closer than this, in pixels, would cover each other. */
const APART = 38;

export interface Group<T> {
  places: T[];
  x: number;
  y: number;
}

/**
 * Places too close together for a sign each. The first of a group gives it its point. What was
 * chosen comes first, then what matters now.
 */
export function group<T>(
  all: readonly { place: T; x: number; y: number; first?: boolean; quiet?: boolean }[],
  apart = APART,
): Group<T>[] {
  const rank = ({ first, quiet }: { first?: boolean; quiet?: boolean }) =>
    first ? 0 : quiet ? 2 : 1;
  const groups: (Group<T> & { rank: number })[] = [];
  for (const one of [...all].sort((a, b) => rank(a) - rank(b))) {
    const near = groups.find(({ x, y }) => Math.hypot(x - one.x, y - one.y) < apart);
    if (!near) groups.push({ places: [one.place], x: one.x, y: one.y, rank: rank(one) });
    // Something quiet hides behind what matters, and is not counted there.
    else if (near.rank === 2 || rank(one) < 2) near.places.push(one.place);
  }
  return groups.map(({ places, x, y }) => ({ places, x, y }));
}

/**
 * The places that a map shows at first. A flight from another continent would make it a map of the
 * world.
 */
export function nearby<T extends Point>(places: readonly T[]): T[] {
  const middle = [...places].sort((a, b) => a.latitude - b.latitude)[places.length >> 1];
  return middle ? places.filter((place) => distance(place, middle) < 400) : [];
}

/** What the map shows by itself: the places that matter now, or all when none of them does. */
export function inView<T extends { id: string }>(
  places: readonly T[],
  quiet?: ReadonlySet<string>,
): readonly T[] {
  const loud = places.filter(({ id }) => !quiet?.has(id));
  return loud.length ? loud : places;
}
