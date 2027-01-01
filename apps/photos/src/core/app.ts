import type { AppInfo } from '@tupa/app-web/session';
import { albumType, directory, film, linkType, tripType } from './model';
import { addSamples, addSampleTrips, hasSamples, removeSamples, sampleFiles } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Photos',
  path: 'photos',
  directory,
  personal: { types: [directory, film, albumType, linkType], beside: tripType },
  addSamples,
  addBeside: addSampleTrips,
  sampleFiles,
  hasSamples,
  removeSamples,
};
