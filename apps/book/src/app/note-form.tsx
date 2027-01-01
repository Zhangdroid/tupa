import { FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { TextArea } from '@tupa/controls';
import { useState } from 'react';
import { addNote, changeNote, removeNote, type NoteInput } from '../core/actions';
import type { Book, Note } from '../core/model';
import { useChanges } from './changes';

/** A line of the book with what someone thinks of it. The page and the day are known already. */
export function NoteForm({
  book,
  note,
  start,
  ...sheet
}: OpenSheet & { book: Book; note?: Note; start?: NoteInput }) {
  const t = useTranslations('note');
  const words = useTranslations('common');
  const store = useRecords();
  const { say, failed } = useChanges();
  const [thought, setThought] = useState(note?.thought ?? '');
  const quote = note?.quote ?? start?.quote ?? '';

  const save = async () => {
    if (!note) return say(words('saved'), await addNote(store, book, { ...start!, thought }));
    // Without words there would be nothing left to show.
    if (!quote && !thought.trim()) return false;
    await changeNote(store, note, { quote, thought });
    return undefined;
  };
  const remove = () => {
    sheet.onClose();
    removeNote(store, note!).then((undo) => say(words('deleted'), undo), failed);
  };

  return (
    <FormSheet
      {...sheet}
      title={t(note ? 'edit' : 'new')}
      onSave={save}
      {...(note && { onDelete: remove })}
    >
      {quote && <blockquote className="bk-quote">{quote}</blockquote>}
      <TextArea
        label={t('thought')}
        example={t('thoughtExample')}
        maxLength={10_000}
        value={thought}
        onChange={(event) => setThought(event.target.value)}
      />
    </FormSheet>
  );
}
