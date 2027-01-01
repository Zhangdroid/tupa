import { personalRecords } from '@tupa/app-web/records';
import type { AppInfo } from '@tupa/app-web/session';
import { habitType, types } from './model';
import { addSamples, addSampleTrip, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Habits',
  names: {
    'zh-Hans': '习惯',
    'zh-Hant': '習慣',
    ja: '習慣',
    ko: '습관',
    fr: 'Habitudes',
    de: 'Gewohnheiten',
    es: 'Hábitos',
  },
  path: 'habits',
  directory: habitType,
  types,
  // Book and Photos say on which days they were used, and the days of a trip count for nothing.
  personal: personalRecords.habits,
  addSamples,
  addBeside: addSampleTrip,
  hasSamples,
  removeSamples,
};
