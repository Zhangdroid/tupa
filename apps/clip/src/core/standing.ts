import type { AppStanding } from '@tupa/app-web/standing';
import { greet } from './greeting';
import { minutesLeft, pageType, readPages } from './model';

export const standing: AppStanding = {
  types: [pageType],
  read(records, { day, clock }) {
    const { page } = greet(readPages(records), day, Number(clock.slice(0, 2)));
    return page?.minutes
      ? { say: 'toRead', title: page.title, minutes: minutesLeft(page) }
      : undefined;
  },
};
