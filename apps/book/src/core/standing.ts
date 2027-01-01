import type { AppStanding } from '@tupa/app-web/standing';
import { bookType, current, fileType, progress, readBooks } from './model';

export const standing: AppStanding = {
  types: [bookType, fileType],
  read(records) {
    const book = current(readBooks(records));
    return book && { say: 'reading', title: book.short, share: progress(book) };
  },
};
