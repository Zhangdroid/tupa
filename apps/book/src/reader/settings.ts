import {
  deviceSettings,
  known,
  readAloud,
  readLook,
  type Aloud,
  type Look,
} from '@tupa/app-web/reading';

/** How one page follows the other. */
export const turnings = ['slide', 'cover', 'curl', 'scroll', 'none'] as const;
export type Turning = (typeof turnings)[number];
export const paces = [1, 2, 3, 4, 5] as const;

export interface ReaderSettings extends Look, Aloud {
  turning: Turning;
  /** Two pages beside each other where the window is wide. */
  spread: boolean;
  /** The left side of the page turns on too, for one hand. */
  onward: boolean;
  /** How fast the pages turn by themselves. */
  pace: number;
  /** Someone has turned pages here before, and knows what a tap in the middle does. */
  met: boolean;
}

export const settings = deviceSettings<ReaderSettings>('tupa.book.reader', (kept) => ({
  ...readLook(kept),
  ...readAloud(kept),
  turning: known(turnings, kept.turning, 'slide'),
  spread: kept.spread !== false,
  onward: kept.onward === true,
  pace: known(paces, kept.pace, 3),
  met: kept.met === true,
}));
