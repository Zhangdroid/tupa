import { personalRecords } from '@tupa/app-web/records';
import type { AppInfo } from '@tupa/app-web/session';
import { directory } from './model';
import { addSamples, addSampleTrips, hasSamples, removeSamples, sampleFiles } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Photos',
  path: 'photos',
  directory,
  personal: personalRecords.photos,
  addSamples,
  addBeside: addSampleTrips,
  sampleFiles,
  hasSamples,
  removeSamples,
};
