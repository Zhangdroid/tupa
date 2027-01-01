import type { AppStanding } from '@tupa/app-web/standing';
import { noteType, readNotes } from './model';

export const standing: AppStanding = {
  types: [noteType],
  read(records) {
    const [last] = readNotes(records);
    return last?.title ? { say: 'written', title: last.title, at: last.changed } : undefined;
  },
};
