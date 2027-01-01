import type { AppInfo } from '@tupa/app-web/session';
import { directory, types } from './model';
import { addSamples, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Sample',
  names: { 'zh-Hans': '示例' },
  path: 'sample',
  directory,
  types,
  addSamples,
  hasSamples,
  removeSamples,
};
