import { DateField, TextArea, TextField, toast, useField } from '@tupa/controls';
import { FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { useState } from 'react';
import { removeItem, saveItem } from '../core/actions';
import type { Item } from '../core/model';

export function ItemForm({ item, ...sheet }: OpenSheet & { item?: Item }) {
  const t = useTranslations();
  const region = useRegion();
  const store = useRecords();
  const title = useField(item?.title ?? '', (value) => (value.trim() ? null : t('error.title')));
  const [day, setDay] = useState(item?.day ?? today());
  const [notes, setNotes] = useState(item?.notes ?? '');

  const save = async () => {
    if (!title.check()) return false;
    await saveItem(store, { title: title.value, day, notes }, item);
    return true;
  };
  const remove = async () => {
    if (!item) return;
    sheet.onClose();
    const undo = await removeItem(store, item);
    toast(t('common.deleted'), { onUndo: () => void undo() });
  };

  return (
    <FormSheet
      {...sheet}
      title={t(item ? 'form.edit' : 'form.new')}
      onSave={save}
      {...(item ? { onDelete: () => void remove() } : {})}
    >
      <TextField
        label={t('form.title')}
        example={t('form.titleExample')}
        maxLength={200}
        autoComplete="off"
        {...title.props}
      />
      <DateField label={t('form.day')} value={day} onValueChange={setDay} locale={region} />
      <TextArea
        label={t('form.notes')}
        example={t('form.notesExample')}
        maxLength={2000}
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
    </FormSheet>
  );
}
