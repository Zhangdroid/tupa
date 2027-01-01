import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { preparePicture } from '@tupa/app-web/photo';
import { useRecords } from '@tupa/app-web/records';
import { Button, toast } from '@tupa/controls';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { addFile, attachFile } from '../core/actions';
import { type Named, readBooks, sameBook } from '../core/model';
import { accepted, openEbook, pagesOf, Unreadable } from '../core/ebook';
import { keepOpen } from './reader/open';
import { useChanges } from './changes';

/** What the server takes for one file. */
const largest = 32 * 1024 * 1024;

/** How many choices of files are on their way to the shelf, or to the page where one opens. */
let adding = 0;
const watchers = new Set<() => void>();
const count = (more: number) => {
  adding += more;
  for (const tell of watchers) tell();
};
const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};
/** Whether books are being added right now. */
export const useIsAdding = () =>
  useSyncExternalStore(
    watch,
    () => adding > 0,
    () => false,
  );

/**
 * Puts files on the shelf. Title, author, cover and chapters are in the file, so nobody is asked for
 * them. A file of a book that is there already goes with that book, and one that was chosen on the page
 * of a book with that one.
 */
export function useShelve(book?: Named) {
  const t = useTranslations('file');
  const store = useRecords();
  const navigate = useNavigate();
  const { failed } = useChanges();
  const add = async (file: File, isOnly: boolean) => {
    if (file.size > largest) throw Error('large');
    const ebook = await openEbook(file, file.name);
    let isKept = false;
    const stay = (id: string) => {
      const own = readBooks(store.getSnapshot().records).find((book) => book.id === id);
      isKept = isOnly && Boolean(own);
      if (isKept) keepOpen(own!.file.assetId, ebook);
      return id;
    };
    try {
      const { title, author, letters, cover } = ebook;
      const own = { file, name: file.name, letters, pages: pagesOf(ebook) };
      const twin = book ?? sameBook(readBooks(store.getSnapshot().records), title, author);
      if (twin) {
        await attachFile(store, twin, own);
        return stay(twin.id);
      }
      // A book without its picture is still the book.
      const picture = cover && (await preparePicture(cover as File).catch(() => undefined));
      return stay(
        await addFile(
          store,
          { title, author, cover: picture && { file: picture.file, ...picture.cover } },
          own,
        ),
      );
    } finally {
      if (!isKept) ebook.close();
    }
  };
  const shelve = async (files: readonly File[]) => {
    const added: string[] = [];
    // A long book takes a few seconds, and nothing else on the page would say so.
    const patience = setTimeout(toast, 400, t('busy'));
    let trouble: string | undefined;
    for (const file of files)
      try {
        added.push(await add(file, files.length === 1));
      } catch (error) {
        if (error instanceof Unreadable) trouble = t(error.trouble, { name: file.name });
        else if (error instanceof Error && error.message === 'large')
          trouble = t('large', { name: file.name });
        else {
          clearTimeout(patience);
          failed(error);
          return;
        }
      }
    clearTimeout(patience);
    const [one] = added;
    if (trouble) toast(trouble);
    else if (one && added.length > 1) toast(t('many', { count: added.length }));
    // One file was chosen to be read.
    if (one && added.length === 1) await navigate({ to: '/$bookId/read', params: { bookId: one } });
  };
  return async (files: readonly File[]) => {
    count(1);
    try {
      await shelve(files);
    } finally {
      count(-1);
    }
  };
}

/** `pick` opens the files of the device. `input` has to stand somewhere on the page. */
export function useFilePick(book?: Named) {
  const shelve = useShelve(book);
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const input = (
    <input
      ref={field}
      type="file"
      accept={accepted}
      multiple={!book}
      hidden
      onChange={({ target }) => {
        const files = [...(target.files ?? [])];
        target.value = '';
        if (!files.length) return;
        setBusy(true);
        void shelve(files).then(() => setBusy(false));
      }}
    />
  );
  return { pick: () => field.current!.click(), input, busy };
}

export function FileButton({
  variant = 'default',
  book,
  children,
}: {
  /** The book that the file belongs to. */
  book?: Named;
  variant?: 'default' | 'primary' | 'ghost';
  children: string;
}) {
  const t = useTranslations('file');
  const { pick, input, busy } = useFilePick(book);
  // The other word may be shorter, and what stands beside the button should not move.
  const [width, setWidth] = useState<number>();
  return (
    <>
      <Button
        variant={variant}
        disabled={busy}
        style={{ minWidth: width }}
        onClick={({ currentTarget }) => {
          setWidth(currentTarget.offsetWidth);
          pick();
        }}
      >
        {busy ? t('busy') : children}
      </Button>
      {input}
    </>
  );
}

/** A book can also be dropped anywhere on the app. */
export function DropBooks() {
  const shelve = useShelve();
  const latest = useRef(shelve);
  latest.current = shelve;
  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length) void latest.current(files);
    };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, []);
  return null;
}
