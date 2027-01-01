import { addDays, daysBetween } from '@tupa/app-web/time';
import { fits, isBegun, minutesLeft, type Page } from './model';

/** Days that a page rests after someone has asked for another one. */
const rest = 14;
/** The minutes of a quiet evening. */
const evening = 25;

/** One sentence. `text` is a message under `greeting`, with what fills it. */
export interface Greeting {
  text:
    | 'left'
    | 'shorts'
    | 'short'
    | 'long'
    | 'waited'
    | 'minutes'
    | 'look'
    | 'coming'
    | 'done'
    | 'clear';
  values: { minutes?: number; count?: number; day?: string };
  /** What stands in front, below the sentence. */
  page?: Page;
}

/**
 * What to read now. What someone has begun comes first, then what fits the hour. Every sentence is
 * true, or another one is taken.
 */
export function greet(pages: readonly Page[], now: string, hour: number): Greeting {
  const open = pages.filter(({ read }) => !read);
  const fresh = open.filter(({ later }) => !later || daysBetween(later.slice(0, 10), now) >= rest);
  // Once every page was put off, the one that rested longest comes back.
  const unread = fresh.length
    ? fresh
    : open.toSorted((a, b) => (a.later < b.later ? -1 : 1)).slice(0, 1);
  const [begun] = unread
    .filter((page) => isBegun(page) && page.opened && daysBetween(page.opened, now) <= 14)
    .sort((a, b) => (a.opened < b.opened ? 1 : -1));
  if (begun) return { text: 'left', values: { minutes: minutesLeft(begun) }, page: begun };

  const kept = unread.filter(({ state, minutes }) => state === 'kept' && minutes);
  if (kept.length) {
    const short = fits(kept, 6);
    if (hour >= 5 && hour < 12 && short.length)
      return short.length > 1
        ? { text: 'shorts', values: { count: short.length }, page: short[0]! }
        : { text: 'short', values: { minutes: minutesLeft(short[0]!) }, page: short[0]! };
    const [long] = kept
      .filter(({ minutes }) => minutes >= 10)
      .sort((a, b) => Math.abs(a.minutes - evening) - Math.abs(b.minutes - evening));
    if ((hour >= 18 || hour < 5) && long)
      return { text: 'long', values: { minutes: long.minutes }, page: long };
    const oldest = kept.at(-1)!;
    if (daysBetween(oldest.kept, now) >= 60)
      return { text: 'waited', values: { day: oldest.kept }, page: oldest };
    return { text: 'minutes', values: { minutes: kept[0]!.minutes }, page: kept[0]! };
  }
  if (unread.length) {
    const page = unread.find(({ state }) => state === 'none');
    return page
      ? { text: 'look', values: {}, page }
      : { text: 'coming', values: { count: unread.length }, page: unread[0]! };
  }
  const week = pages.filter(({ read }) => read > addDays(now, -7));
  return week.length
    ? { text: 'done', values: { count: week.length } }
    : { text: 'clear', values: {} };
}
