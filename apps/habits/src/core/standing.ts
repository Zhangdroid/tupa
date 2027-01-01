import type { AppStanding } from '@tupa/app-web/standing';
import { briefOf } from './brief';
import {
  bookEntryType,
  bookFileType,
  bookType,
  dayOf,
  habitType,
  monthType,
  photoType,
  readHouse,
  tripType,
} from './model';

export const standing: AppStanding = {
  types: [habitType, monthType, bookType, bookFileType, bookEntryType, photoType],
  trips: [tripType],
  read(records, { day, zones, weekStart }) {
    const house = readHouse(records, zones, day);
    if (!house.habits.length) return undefined;
    const { brief, notice } = briefOf(house, dayOf(house, day, day, weekStart), day, weekStart);
    const week = notice?.say === 'week' && { done: notice.done, of: notice.of };
    if (brief.say === 'open') return { say: 'habits', left: brief.count, ...week };
    return brief.say === 'allDone' ? { say: 'habits', left: 0, ...week } : undefined;
  },
};
