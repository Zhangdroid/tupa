import { useNavigate } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { Empty } from '@tupa/app-web/parts';
import { useRecords, useSnapshot } from '@tupa/app-web/records';
import { saveFile } from '@tupa/app-web/save-file';
import { Button, Grow, Progress, toast } from '@tupa/controls';
import { useEffect } from 'react';
import { notesText } from '../core/actions';
import { scriptOf } from '../core/look';
import { namedBook, progress, type Book, type Note } from '../core/model';
import { BookForm } from './book-form';
import { useChanges } from './changes';
import { Cover, travel } from './cover';
import { useLibrary } from './library';
import { NoteForm } from './note-form';
import { BarButton, InnerPage } from './page';
import { FileButton } from './shelve';
import { ReadLink } from './read-link';
import { useWords } from './words';

/** What there is to know of one book, and everything that was kept of it. */
export function BookPage({ id }: { id: string }) {
  const t = useTranslations('book');
  const common = useTranslations('common');
  const words = useWords();
  const navigate = useNavigate();
  const show = useSheets();
  const { books, known } = useLibrary();
  const { records } = useSnapshot();
  const store = useRecords();

  const book = books.find((one) => one.id === id);
  const title = book?.title;
  useEffect(() => {
    if (title) document.title = title;
    return () => {
      document.title = 'Book';
    };
  }, [title]);
  const named = !book && known ? namedBook(records, id) : undefined;
  if (named)
    return (
      <InnerPage>
        <div className="bk-book">
          <div className="bk-side">
            <Cover book={named} large />
          </div>
          <div className="bk-main">
            <div className="bk-name">
              <h1 className="t-title" lang={scriptOf(named.title)}>
                {named.title}
              </h1>
              <p>{[named.author, named.year].filter(Boolean).join(' · ')}</p>
            </div>
            <p>{t('noFile')}</p>
            <div className="bk-actions">
              <FileButton variant="primary" book={named}>
                {t('addFile')}
              </FileButton>
            </div>
          </div>
        </div>
      </InnerPage>
    );
  if (!book)
    return (
      <InnerPage>
        {known ? (
          <Empty
            title={t('gone')}
            action={t('toHome')}
            onAction={() => void navigate({ to: '/' })}
          />
        ) : (
          <div aria-busy="true" />
        )}
      </InnerPage>
    );
  const { author, year, pages, page, file } = book;
  const keep = async () => {
    const original = await store.file(file.zoneId, file.assetId).catch(() => undefined);
    if (!original) return toast(t('fileAway'));
    saveFile(original, file.name || `${book.title}.epub`);
    return toast(common('saved'));
  };
  const facts = [author, year && String(year), pages && t('pages', { count: pages })];
  return (
    <InnerPage
      actions={
        <>
          <BarButton icon="download" label={t('saveFile')} onClick={() => void keep()} />
          <BarButton
            icon="edit"
            label={t('edit')}
            onClick={() => show((sheet) => <BookForm {...sheet} book={book} />)}
          />
        </>
      }
    >
      <div className="bk-book">
        <div className="bk-side">
          <span style={travel(book)}>
            <Cover book={book} large />
          </span>
        </div>
        <div className="bk-main">
          <div className="bk-name">
            <h1 className="t-title" lang={scriptOf(book.title)}>
              {book.title}
            </h1>
            <p>{facts.filter(Boolean).join(' · ')}</p>
          </div>
          {page > 0 && (
            <div className="bk-now">
              <p>
                {[words.place(book), !file.done && t('pageOf', { page, pages })]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <Progress value={progress(book)} aria-label={words.place(book)} />
            </div>
          )}
          <div className="bk-actions">
            <ReadLink book={book} />
          </div>
          {book.notes.length > 0 && <Notes book={book} />}
        </div>
      </div>
    </InnerPage>
  );
}

function Notes({ book }: { book: Book }) {
  const t = useTranslations('book');
  const { failed } = useChanges();
  return (
    <section className="bk-notes">
      <header>
        <h2 className="t-heading">{t('notes')}</h2>
        <Button
          onClick={() =>
            void navigator.clipboard
              .writeText(notesText(book, (page) => t('page', { page })))
              .then(() => toast(t('notesCopied')), failed)
          }
        >
          {t('copyNotes')}
        </Button>
      </header>
      <Grow>
        <ol>
          {book.notes.map((note) => (
            <li key={note.id}>
              <Kept book={book} note={note} />
            </li>
          ))}
        </ol>
      </Grow>
    </section>
  );
}

function Kept({ book, note }: { book: Book; note: Note }) {
  const t = useTranslations('book');
  const words = useWords();
  const show = useSheets();
  const { day, page, quote, thought } = note;
  const inside = (
    <Grow>
      <span className="bk-said">
        <span className="bk-when">
          {page > 0 && <b>{t('page', { page })}</b>}
          {day && <span>{words.day(day)}</span>}
        </span>
        <span className="bk-words">
          {quote && (
            <b>
              <q>{quote}</q>
            </b>
          )}
          {thought && <b>{thought}</b>}
        </span>
      </span>
    </Grow>
  );
  // What another app keeps is changed there.
  if (note.foreign) return <div className="bk-note">{inside}</div>;
  return (
    <button
      type="button"
      className="bk-note"
      onClick={() => show((sheet) => <NoteForm {...sheet} book={book} note={note} />)}
    >
      {inside}
    </button>
  );
}
