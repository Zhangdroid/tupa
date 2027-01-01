import type { AppInfo } from '@tupa/app-web/session';
import { bookType, entryType, fileType, passageType, types } from './model';
import { addSamples, hasSamples, removeSamples, sampleFiles } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Book',
  names: { 'zh-Hans': '图书' },
  path: 'book',
  directory: bookType,
  // In the zone that everyone has, where a note or an assistant finds the same books.
  personal: { types: [bookType, entryType, fileType, passageType] },
  types,
  addSamples,
  sampleFiles,
  hasSamples,
  removeSamples,
};
