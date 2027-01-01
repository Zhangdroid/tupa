import { TextField, toast, useField } from '@tupa/controls';
import { FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { parseAmount } from '@tupa/app-web/money';
import { useRecords } from '@tupa/app-web/records';
import { saveLimit } from '../core/actions';
import { useState } from 'react';
import { fromMinor } from '../core/model';
import { useBook, useWords } from './book';

/** The most that a month may cost. `usual` is what the last one did. */
export function LimitForm({ usual, ...sheet }: OpenSheet & { usual: number }) {
  const t = useTranslations();
  const words = useWords();
  const store = useRecords();
  const { limit, currency: main } = useBook();
  const currency = limit?.currency ?? main;
  // A first limit is there as soon as it is saved, and the form then still says so.
  const [had] = useState(Boolean(limit));
  const amount = useField(limit ? String(fromMinor(limit.minor, currency)) : '', (value) =>
    parseAmount(value, currency) ? null : t('error.amount'),
  );
  const save = async () => {
    if (!amount.check()) return false;
    await saveLimit(store, limit, { minor: parseAmount(amount.value, currency)!, currency });
    return true;
  };
  const remove = async () => {
    sheet.onClose();
    await saveLimit(store, limit, undefined);
    toast(t('limit.gone'), { onUndo: () => void saveLimit(store, undefined, limit) });
  };
  return (
    <FormSheet
      {...sheet}
      title={t('limit.title')}
      onSave={save}
      {...(had && { onDelete: () => void remove() })}
    >
      <TextField
        label={t('limit.amount', { currency })}
        inputMode="decimal"
        autoComplete="off"
        {...amount.props}
      />
      <p className="a-form-note">
        {t(usual ? 'limit.usual' : 'limit.note', { amount: words.money(usual, main) })}
      </p>
    </FormSheet>
  );
}
