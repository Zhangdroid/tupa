import { useSmall } from '@tupa/app-web/photo/small';
import { useFile } from '@tupa/app-web/photo';
import type { CSSProperties } from 'react';
import { clothOf, inkOn, printSize } from '../core/look';
import type { Book, Named } from '../core/model';

/** The same name on two pages lets the book travel from one to the other. */
export const travel = (book: Pick<Book, 'id'>) => ({ viewTransitionName: `book-${book.id}` });

/** Nearly every book is between square and this narrow. A picture of something else is cut to it. */
export const shapeOf = (width: number, height: number) =>
  Math.min(1, Math.max(0.6, width / height)).toFixed(3);

/**
 * The front of a book: its picture, or cloth with the title on it. It is as wide as its place.
 */
export function Cover({
  book,
  large = false,
}: {
  book: Named;
  /** Reads the whole file, for the page of the book. */
  large?: boolean;
}) {
  const shot = book.cover && { zoneId: book.zoneId, assetId: book.cover.assetId };
  const thumb = useSmall(shot);
  const file = useFile(large ? book.zoneId : undefined, book.cover?.assetId);
  if (!book.cover) return <Cloth title={book.title} author={book.author} />;
  const { width, height, color } = book.cover;
  const url = file ?? thumb?.url;
  return (
    <span
      className="bk-cover"
      style={{ '--color': color, aspectRatio: shapeOf(width, height) } as CSSProperties}
    >
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </span>
  );
}

export function Cloth({ title, author }: { title: string; author: string }) {
  const color = clothOf({ title });
  return (
    <span
      className="bk-cover bk-cloth"
      style={
        {
          ...{ '--color': color, '--print': inkOn(color) },
          '--size': `${printSize(title)}cqi`,
        } as CSSProperties
      }
    >
      <span>
        <b>{title}</b>
        {author && <span>{author}</span>}
      </span>
    </span>
  );
}
