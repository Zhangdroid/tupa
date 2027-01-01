import { personalRecords } from '@tupa/app-web/records';
import type { AppInfo } from '@tupa/app-web/session';
import { entryType, types } from './model';
import { addSamples, addSampleTrips, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Money',
  names: { 'zh-Hans': '记账' },
  path: 'money',
  directory: entryType,
  types,
  personal: personalRecords.money,
  addSamples,
  addBeside: addSampleTrips,
  hasSamples,
  removeSamples,
};
