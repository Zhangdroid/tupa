import { TextField, toast, useField } from '@tupa/controls';
import { FormSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import type { PurchaseRecord, Stop, TripView } from '../core/model';
import { ExpenseFields, useExpense } from './expense-fields';

/** Changes an expense, or adds what a plan has cost. Other new ones come from `AddSheet`. */
export function ExpenseForm({
  open,
  onClose,
  onReopen,
  trip,
  purchase: record,
  about,
  refund,
}: {
  open: boolean;
  onClose: () => void;
  onReopen?: (() => void) | undefined;
  trip: TripView;
  purchase?: PurchaseRecord;
  /** The plan that this money is for. */
  about?: Stop;
  /** Money that came back and makes it smaller. */
  refund?: number;
}) {
  const t = useTranslations();
  const store = useRecords();
  const title = useField(
    record?.payload.purchase.title ?? about?.record.payload.title ?? '',
    (value) => (value.trim() ? null : t('error.expense')),
  );
  const form = useExpense({ trip, purchase: record, about, refund });

  const save = async () => {
    const undo = title.check() && (await form.save(title.value));
    if (!undo) return false;
    toast(t(record ? 'common.saved' : 'add.toMoney'), { onUndo: () => void undo() });
    return true;
  };
  const remove = async (id: string) => {
    onClose();
    await store.write(trip.zoneId, [{ kind: 'remove', id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id }]),
    });
  };

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      onReopen={onReopen}
      title={t(record ? (record.locked ? 'nav.expense' : 'form.editExpense') : 'form.newExpense')}
      locked={
        trip.readOnly ? t('trip.lookOnly') : record?.locked ? t('form.settledExpense') : undefined
      }
      onSave={save}
      {...(record ? { onDelete: () => void remove(record.id) } : {})}
    >
      <ExpenseFields form={form}>
        <TextField
          label={t('form.expenseTitle')}
          example={t('form.expenseExample')}
          autoComplete="off"
          maxLength={300}
          {...title.props}
        />
      </ExpenseFields>
    </FormSheet>
  );
}
