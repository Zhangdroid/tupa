import type { AppInfo } from '@tupa/app-web/session';
import {
  lineType,
  linkType,
  noteType,
  personType,
  photoType,
  taskType,
  travelerType,
  tripType,
  types,
} from './model';
import { addSamples, addSampleTrip, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'People',
  names: {
    'zh-Hans': '亲友',
    'zh-Hant': '親友',
    ja: '大切な人',
    ko: '소중한 사람',
    fr: 'Proches',
    de: 'Menschen',
    es: 'Mi gente',
  },
  path: 'people',
  directory: personType,
  types,
  // Trips say who came along, photos who is in them, and notes whom they mention. The line for a gift
  // goes on the list of To-do.
  personal: {
    types: [personType, lineType, photoType, linkType, noteType, taskType],
    beside: tripType,
    inside: { types: [travelerType] },
  },
  addSamples,
  addBeside: addSampleTrip,
  hasSamples,
  removeSamples,
};
