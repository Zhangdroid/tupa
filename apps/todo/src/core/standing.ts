import { noteType } from '@tupa/app-web/notes';
import type { AppStanding } from '@tupa/app-web/standing';
import { briefOf } from './brief';
import { boardOf, taskType, travelerType, tripType } from './model';

export const standing: AppStanding = {
  types: [taskType, noteType],
  trips: [tripType, travelerType, taskType],
  read(records, { day, clock, zones }) {
    const brief = briefOf(boardOf(records, zones, day), { day, clock });
    if (brief.say === 'open') return brief;
    return brief.say === 'allDone' ? { say: 'allDone' } : undefined;
  },
};
