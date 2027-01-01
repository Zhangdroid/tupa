import type { AppInfo } from '@tupa/app-web/session';
import { noteType } from '@tupa/app-web/notes';
import { taskType, travelerType, tripType } from './model';
import { addSamples, addSampleTrip, hasSamples, removeSamples } from './samples';

/** What this app is, for its pages and for the public demo, which fills it with its examples. */
export const app: AppInfo = {
  name: 'To-do',
  names: {
    'zh-Hans': '待办',
    'zh-Hant': '待辦',
    ja: 'やること',
    ko: '할 일',
    fr: 'À faire',
    de: 'Aufgaben',
    es: 'Tareas',
  },
  path: 'todo',
  directory: taskType,
  // The list of a trip and the boxes in a note are things to do as well, so it reads them where they are.
  personal: {
    types: [taskType, noteType],
    beside: tripType,
    inside: { types: [taskType, travelerType], write: [taskType] },
  },
  addSamples,
  addBeside: addSampleTrip,
  hasSamples,
  removeSamples,
};
