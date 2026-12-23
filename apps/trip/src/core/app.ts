import type { AppInfo } from '@tupa/app-web/session';
import { addSamples, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Trip',
  path: 'trip',
  directory: 'tupa.trip',
  addSamples,
  hasSamples,
  removeSamples,
};
