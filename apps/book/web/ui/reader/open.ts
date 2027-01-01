import { useRecords } from '@tupa/app-web/records';
import { useEffect, useState } from 'react';
import type { BookFile } from '../../core/model';
import { openEbook, Unreadable, type Ebook } from '../../core/ebook';

/** The book that was open last stays unpacked, so that going back to it takes no time. */
let kept: { assetId: string; book: Promise<Ebook> } | undefined;

/** A book that was just taken apart to put it on the shelf is not taken apart again to read it. */
export function keepOpen(assetId: string, ebook: Ebook) {
  void kept?.book.then(
    (book) => book.close(),
    () => {},
  );
  kept = { assetId, book: Promise.resolve(ebook) };
}

export type Opened =
  | { state: 'opening' }
  | { state: 'open'; ebook: Ebook }
  /** `away` means the file is on the server and cannot be reached now. */
  | { state: 'failed'; reason: 'away' | 'broken' };

export function useEbook(file: BookFile | undefined): Opened & { again: () => void } {
  const store = useRecords();
  const [opened, setOpened] = useState<Opened>({ state: 'opening' });
  const [turn, setTurn] = useState(0);
  const { assetId, zoneId, name } = file ?? {};
  useEffect(() => {
    if (!assetId || !zoneId) return;
    let current = true;
    if (kept?.assetId !== assetId) {
      void kept?.book.then(
        (book) => book.close(),
        () => {},
      );
      const book = store.file(zoneId, assetId).then((blob) => {
        if (!blob) throw Error('file_unavailable');
        return openEbook(blob, name ?? '');
      });
      kept = { assetId, book };
      book.catch(() => {
        if (kept?.book === book) kept = undefined;
      });
    }
    kept.book.then(
      (ebook) => current && setOpened({ state: 'open', ebook }),
      (error: unknown) =>
        current &&
        setOpened({ state: 'failed', reason: error instanceof Unreadable ? 'broken' : 'away' }),
    );
    return () => {
      current = false;
    };
  }, [store, assetId, zoneId, name, turn]);
  const again = () => {
    setOpened({ state: 'opening' });
    setTurn((n) => n + 1);
  };
  return { ...opened, again };
}
