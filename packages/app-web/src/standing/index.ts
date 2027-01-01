import type { RateOf } from '../money';
import type { RateNeed } from '../world/rates';
import type { CloudRecord } from '@tupa/schemas';
import type { JoinedZones } from '@tupa/schemas/members';

/** The one thing that matters in an app right now. The home page has the words for it. */
export type Standing =
  /** Things to do today, and how many of them waited too long. */
  | { say: 'open'; count: number; late: number }
  | { say: 'allDone' }
  /** Habits left for today, and how many were kept in the last seven days. */
  | { say: 'habits'; left: number; done?: number; of?: number }
  /** What this month has cost so far. */
  | { say: 'spent'; minor: number; currency: string }
  /** The next day of someone, such as a birthday, or a day with a name of its own. */
  | { say: 'day'; names: string[]; years?: number; title?: string; left: number }
  /** What was written last, and when, in milliseconds. */
  | { say: 'written'; title: string; at: number }
  | { say: 'pictures'; count: number }
  /** The book to go on with, read up to `share` of it, from 0 to 1. */
  | { say: 'reading'; title: string; share: number }
  | { say: 'toRead'; title: string; minutes: number };

export interface Now {
  /** Such as 2026-12-24. */
  day: string;
  /** Such as 18:30. */
  clock: string;
  /** The first day of the week for this person, where 0 is Sunday. */
  weekStart: number;
  /** Who looks. */
  user: { id: string; name: string };
  zones: Readonly<JoinedZones>;
  /** How many records of a type the person has, without what lies in trips. */
  count: (type: string) => number;
  /** The currency of the person. `chosen` when they picked it in the settings. */
  currency: { chosen: string | undefined; usual: string };
  ratesFor: (needs: readonly RateNeed[]) => Promise<(to: string) => RateOf>;
}

/**
 * How an app says on the home page how things stand. It lives in `src/core/standing.ts` of the app
 * and asks the same functions as its first screen, so that both always say the same.
 */
export interface AppStanding {
  /** The records it reads. Of the personal zone only, except for those in `trips`. */
  types: readonly string[];
  /** Types that it also reads in trips, those of others too. */
  trips?: readonly string[];
  read: (
    records: readonly CloudRecord[],
    now: Now,
  ) => Standing | undefined | Promise<Standing | undefined>;
}
