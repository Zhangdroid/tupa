import type { AppInfo } from '@tupa/app-web/session';
import { entryType, limitType, tripType, types } from './model';
import { addSamples, addSampleTrips, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Money',
  names: { 'zh-Hans': '记账' },
  path: 'money',
  directory: entryType,
  types,
  personal: {
    types: [entryType, limitType],
    beside: tripType,
    // Only read. An expense of a trip is changed in Trip, which knows who shares it.
    inside: { types: ['tupa.purchase', 'tupa.participant'] },
  },
  addSamples,
  addBeside: addSampleTrips,
  hasSamples,
  removeSamples,
};
