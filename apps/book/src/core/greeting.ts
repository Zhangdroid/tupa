import { daysBetween, today } from '@tupa/app-web/time';
import { current, type Book } from './model';

/** One sentence. `text` is a message under `greeting`, with what fills it. */
export interface Greeting {
  text: 'begin' | 'back' | 'near' | 'at' | 'done';
  values: Record<string, string | number>;
  /** What the sentence talks about. */
  book?: Book;
}

/** What a friend would say who knows these books. Every sentence is true, or it is left out. */
export function greet(books: readonly Book[], now = new Date()): Greeting {
  const book = current(books);
  const [last] = books;
  if (!book) return { text: 'done', values: { title: last?.short ?? '' } };
  const { page, pages, file, short } = book;
  const values = { title: short, page };
  if (!page) return { text: 'begin', values, book };
  const opened = file.opened && today(undefined, new Date(file.opened));
  if (opened && daysBetween(opened, today(undefined, now)) >= 7)
    return { text: 'back', values, book };
  const left = pages - page;
  if (left <= Math.max(5, pages * 0.05)) return { text: 'near', values: { ...values, left }, book };
  return { text: 'at', values, book };
}
