import { personalRecords } from '@tupa/app-web/records';
import type { AppInfo } from '@tupa/app-web/session';
import { pageType, types } from './model';
import { addSamples, hasSamples, removeSamples, sampleFiles } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Clip',
  names: { 'zh-Hans': '收藏', 'zh-Hant': '收藏' },
  path: 'clip',
  directory: pageType,
  // In the zone that everyone has, where a note or an assistant finds the same pages.
  personal: personalRecords.clip,
  types,
  addSamples,
  sampleFiles,
  hasSamples,
  removeSamples,
};
