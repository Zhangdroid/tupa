import { type Count, COUNTS, SITES, startCounting } from '@tupa/counts';

let add: Count = () => {};
/** Counts that something was pressed, by its name only. Links are counted without it. */
export const count: Count = (name) => add(name);
export const countHere = () => {
  add = startCounting(COUNTS, SITES);
};
