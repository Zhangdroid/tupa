import type { AppStanding } from '@tupa/app-web/standing';
import { directory, film } from './model';

export const standing: AppStanding = {
  types: [],
  read(_, { count }) {
    const pictures = count(directory) + count(film);
    return pictures ? { say: 'pictures', count: pictures } : undefined;
  },
};
