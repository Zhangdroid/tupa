import { useNavigate } from '@tanstack/react-router';
import { CropSheet } from '@tupa/account/react';
import { Choices, FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { preparePicture } from '@tupa/app-web/photo';
import { useRecords } from '@tupa/app-web/records';
import { Button, Segmented, TextField, useField } from '@tupa/controls';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { changeBook, markBook, removeBook, type NewCover } from '../core/actions';
import { stateOf, states, type Book } from '../core/model';
import { useChanges } from './changes';
import { Cloth, Cover, shapeOf } from './cover';

/** Width over height of most printed books. */
const printed = 2 / 3;

/** What the file says about itself is often wrong, so title, author and cover can be changed. */
export function BookForm({ book, ...sheet }: OpenSheet & { book: Book }) {
  const t = useTranslations('form');
  const shelf = useTranslations('home');
  const store = useRecords();
  const navigate = useNavigate();
  const { say, failed } = useChanges();
  const title = useField(book.title, (value) => (value.trim() ? null : t('noTitle')));
  const [author, setAuthor] = useState(book.author);
  const before = stateOf(book);
  const [state, setState] = useState(before);
  const [cover, setCover] = useState<NewCover | null>();
  const [oddPicture, setOddPicture] = useState(false);
  /** A picture that was chosen and not cut yet. */
  const [chosen, setChosen] = useState<Blob>();
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setOddPicture(false);
    try {
      const { file: picture, cover } = await preparePicture(file);
      const { width, height } = cover;
      // A photo of the book on a table has the table on it. A cover from the web is a cover already.
      if (Math.abs(width / height - printed) < 0.06) setCover({ file: picture, ...cover });
      else setChosen(picture);
    } catch {
      setOddPicture(true);
    }
  };
  const input = useRef<HTMLInputElement>(null);
  const save = async () => {
    if (!title.check()) return false;
    await changeBook(store, book, { title: title.value, author, cover });
    if (state !== before) await markBook(store, book, state);
    return undefined;
  };
  const remove = () => {
    sheet.onClose();
    void navigate({ to: '/' });
    removeBook(store, book).then(
      (undo) => say(t('bookDeleted', { title: book.short }), undo),
      failed,
    );
  };

  return (
    <FormSheet {...sheet} title={t('edit')} onSave={save} onDelete={remove}>
      <TextField {...title.props} label={t('title')} maxLength={300} autoComplete="off" />
      <TextField
        label={t('author')}
        maxLength={200}
        autoComplete="off"
        value={author}
        onChange={(event) => setAuthor(event.target.value)}
      />
      <Choices label={t('state')}>
        <Segmented
          aria-label={t('state')}
          // Nobody can be in the middle of a book that has no place.
          items={states
            .filter((value) => value !== 'reading' || book.file.place > 0)
            .map((value) => ({ value, label: shelf(value) }))}
          value={state}
          onValueChange={setState}
        />
      </Choices>
      <Picture
        {...{ book, cover, author, input }}
        title={title.value}
        odd={oddPicture}
        onChoose={(file) => void choose(file)}
        onRemove={() => setCover(null)}
      />
      <CropSheet
        title={t('cover')}
        photo={chosen}
        ratio={printed}
        onSave={async (file) => {
          const picture = await preparePicture(file);
          setCover({ file: picture.file, ...picture.cover });
        }}
        onAnother={() => input.current!.click()}
        onClose={() => setChosen(undefined)}
      />
    </FormSheet>
  );
}

function Picture({
  book,
  input,
  cover,
  title,
  author,
  odd,
  onChoose,
  onRemove,
}: {
  book: Book;
  input: RefObject<HTMLInputElement | null>;
  cover: NewCover | null | undefined;
  title: string;
  author: string;
  odd: boolean;
  onChoose: (file: File | undefined) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('form');
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!cover) return setUrl(undefined);
    const next = URL.createObjectURL(cover.file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [cover]);
  const kept = book.cover && cover === undefined;
  return (
    <div className="bk-picture">
      <div aria-hidden="true">
        {cover && url ? (
          <span
            className="bk-cover"
            style={{ aspectRatio: shapeOf(cover.width, cover.height), background: cover.color }}
          >
            <img src={url} alt="" />
          </span>
        ) : kept ? (
          <Cover book={book} />
        ) : (
          <Cloth title={title || '…'} author={author} />
        )}
      </div>
      <div>
        <span>{t('cover')}</span>
        <Button onClick={() => input.current!.click()}>
          {t(cover || kept ? 'otherCover' : 'chooseCover')}
        </Button>
        {(cover || kept) && (
          <Button variant="ghost" onClick={onRemove}>
            {t('noCover')}
          </Button>
        )}
        {odd && <p role="alert">{t('oddCover')}</p>}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          onChoose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
  );
}
