import type { Measure } from '@tupa/app-web/reading';
import type { ReaderSettings } from './settings';
import type { Ebook } from '../../core/ebook';

/** Which letters are on the screen, counted in the whole book. */
export interface Shown {
  place: number;
  /** The first letter behind them. */
  until: number;
  section: number;
  /** Pages of this section, from 0. A text that scrolls has none. */
  page: number;
  count: number;
  isFirst: boolean;
  isLast: boolean;
}
/** A section that is on the page, to mark something in it. */
export interface Piece {
  start: number;
  letters: number;
  element: HTMLElement;
  map: Measure;
}
/** The small words above and below the text. */
export type Label = (shown: Shown) => { head: string; left: string; right: string };

/** What the reader asks of its pages, whether they turn or scroll. */
export interface View {
  /** Returns false at the end of the book. */
  turn: (by: 1 | -1) => boolean;
  go: (place: number) => void;
  /** Turns on when these letters are not on the screen. */
  reveal: (from: number) => void;
  pieces: () => Piece[];
  /** Moves a text that scrolls by so many pixels. */
  creep?: (by: number) => void;
}
export interface ViewProps {
  ebook: Ebook;
  /** Where to begin. */
  start: number;
  look: ReaderSettings;
  label: Label;
  onShown: (shown: Shown) => void;
  /** Other sections are on the page now, so marks have to be drawn again. */
  onPieces: () => void;
  /** Someone turned the page by hand. */
  onTurn: (by: 1 | -1) => void;
}

/** Puts the pictures of a section in, which lie in the file. `done` runs once all of them are there. */
export function loadPictures(element: HTMLElement, ebook: Ebook, done: () => void) {
  const pictures = [...element.querySelectorAll<HTMLImageElement>('img[data-path]')];
  if (!pictures.length) return;
  void Promise.all(
    pictures.map(async (picture) => {
      const url = await ebook.picture(picture.dataset.path!).catch(() => undefined);
      if (!url) return picture.remove();
      picture.src = url;
      await picture.decode().catch(() => {});
      // A sign that nobody could type, or the mark of a note, stands in its line.
      const { naturalHeight: height } = picture;
      const line = picture.closest('p, li, h1, h2, h3, h4, td');
      if (picture.closest('sup, sub') || (height <= 72 && line?.textContent.trim()))
        picture.dataset.inline = '';
    }),
  ).then(done);
}

export const sectionAt = ({ sections }: Ebook, place: number) =>
  Math.max(
    0,
    sections.findLastIndex(({ start }) => start <= place),
  );
