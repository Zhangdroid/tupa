import { personalRecords } from '@tupa/app-web/records';
import type { AppInfo } from '@tupa/app-web/session';
import { noteType } from './model';
import { addSamples, addSampleTrips, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'Note',
  names: { 'zh-Hans': '笔记' },
  path: 'note',
  directory: noteType,
  // A note can hold anything, so the app reads everything of the person that is worth a card.
  personal: personalRecords.note,
  addSamples,
  addBeside: addSampleTrips,
  hasSamples,
  removeSamples,
};
