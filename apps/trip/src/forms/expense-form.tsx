import { Chip, DateField, SelectField, TextField, toast, useField } from '@tupa/controls';
import { Choices, FormSheet } from '@tupa/app-web/form';
import { Face } from '@tupa/app-web/parts';
import { homeCurrency } from '@tupa/account/preferences';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useState } from 'react';
import { useFormats } from '../app/format';
import { savePurchase } from '../core/actions';
import type { PurchaseRecord, Stop, TripView } from '../core/model';
import { amountText, parseAmount } from '../core/money';
import { today } from '../core/time';

export function ExpenseForm({
  open,
  onClose,
  trip,
  purchase: record,
  about,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  purchase?: PurchaseRecord;
  /** The plan that this money is for. */
  about?: Stop;
}) {
  const t = useTranslations();
  const region = useRegion();
  const formats = useFormats();
  const store = useRecords();
  const before = record?.payload.purchase;
  const home = homeCurrency();
  const people = trip.people;

  const [currency, setCurrency] = useState(before?.currency ?? trip.details.currency ?? home);
  const amount = useField(before ? amountText(before.totalMinor, before.currency) : '', (value) =>
    parseAmount(value, currency) ? null : t('error.amount', { example: '1280' }),
  );
  const title = useField(before?.title ?? about?.record.payload.title ?? '', (value) =>
    value.trim() ? null : t('error.expense'),
  );
  const [day, setDay] = useState(before?.day ?? about?.day ?? today(trip.timeZone));
  const [payer, setPayer] = useState(before?.payer ?? people[0]?.id ?? '');
  const [sharedBy, setSharedBy] = useState<string[]>(
    before?.shares.map((share) => share.participant) ?? people.map((person) => person.id),
  );
  const [nobody, setNobody] = useState(false);

  const minor = parseAmount(amount.value, currency);
  const currencies = [
    ...new Set(
      [
        currency,
        trip.details.currency,
        home,
        ...trip.purchases.map((other) => other.payload.purchase.currency),
        'USD',
        'EUR',
      ].filter((code) => code !== undefined),
    ),
  ];

  const save = async () => {
    setNobody(!sharedBy.length);
    if (!amount.check() || !title.check() || !sharedBy.length || !minor) return false;
    await savePurchase(
      store,
      trip.zoneId,
      { title: title.value, minor, currency, day, payer, sharedBy },
      record,
    );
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
      title={t(record ? (record.locked ? 'nav.expense' : 'form.editExpense') : 'form.newExpense')}
      locked={record?.locked ? t('form.settledExpense') : undefined}
      onSave={save}
      {...(record ? { onDelete: () => void remove(record.id) } : {})}
    >
      <div className="amount">
        <TextField
          label={t('form.amount')}
          inputMode="decimal"
          autoComplete="off"
          {...amount.props}
        />
        <SelectField
          label={t('form.money')}
          value={currency}
          onValueChange={setCurrency}
          items={currencies.map((code) => ({ value: code, label: code }))}
        />
      </div>
      <TextField
        label={t('form.expenseTitle')}
        example={t('form.expenseExample')}
        autoComplete="off"
        maxLength={300}
        {...title.props}
      />
      <DateField
        label={t('form.when')}
        value={day}
        onValueChange={setDay}
        locale={region}
        marked={trip.days.map((item) => item.day)}
      />
      {people.length > 1 && (
        <>
          <Choices label={t('form.payer')}>
            {people.map((person, index) => (
              <Chip
                key={person.id}
                pressed={payer === person.id}
                onPressedChange={() => setPayer(person.id)}
              >
                <Face name={person.payload.name} index={index} />
                {person.payload.name}
              </Chip>
            ))}
          </Choices>
          <Choices label={t('form.sharedBy')}>
            {people.map((person, index) => (
              <Chip
                key={person.id}
                pressed={sharedBy.includes(person.id)}
                onPressedChange={(on) =>
                  setSharedBy(
                    on ? [...sharedBy, person.id] : sharedBy.filter((id) => id !== person.id),
                  )
                }
              >
                <Face name={person.payload.name} index={index} />
                {person.payload.name}
              </Chip>
            ))}
          </Choices>
          <p className="hint" role="status">
            {nobody && !sharedBy.length
              ? t('error.sharedBy')
              : minor && sharedBy.length
                ? t('form.each', {
                    amount: formats.money(Math.floor(minor / sharedBy.length), currency),
                  })
                : ' '}
          </p>
        </>
      )}
    </FormSheet>
  );
}
