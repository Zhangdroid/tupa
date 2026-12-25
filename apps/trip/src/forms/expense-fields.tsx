import { Button, Chip, DateField, SelectField, TextField } from '@tupa/controls';
import { homeCurrency } from '@tupa/account/preferences';
import { Choices } from '@tupa/app-web/form';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { Face } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { type ReactNode, useRef, useState } from 'react';
import { useCurrencies } from '../app/currencies';
import { useFormats } from '../app/format';
import { savePurchase } from '../core/actions';
import { faceOf, type PurchaseRecord, type Stop, type TripView } from '../core/model';
import { amountText, isUneven, parseAmount, parseShare, splitShares } from '../core/money';
import { today } from '../core/time';
import { point, useChecked } from './checked';
import { useLayers } from './layers';
import { Took } from './stop-fields';

export interface ExpenseValues {
  price: string;
  currency: string;
  day: string;
  payer: string;
  sharedBy: string[];
  /** What was typed for some of them. Without it they share equally. */
  own?: Record<string, string> | undefined;
}

/** Everything about an expense except its name. */
export function useExpense({
  trip,
  purchase: record,
  about,
  refund = 0,
  read,
}: {
  trip: TripView;
  purchase?: PurchaseRecord | undefined;
  /** The plan that this money is for. */
  about?: Stop | undefined;
  /** Money that came back and makes it smaller. */
  refund?: number | undefined;
  /** What a sentence says now. */
  read?: Partial<ExpenseValues> | undefined;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const store = useRecords();
  const before = record?.payload.purchase;
  const plan = about?.record.payload.itineraryV1;
  const { people } = trip;
  const layers = useLayers<ExpenseValues>(
    () => ({
      price: before
        ? amountText(before.totalMinor - refund, before.currency)
        : plan?.price
          ? amountText(plan.price.minor, plan.price.currency)
          : '',
      currency:
        before?.currency ?? plan?.price?.currency ?? trip.details.currency ?? homeCurrency(),
      day: before?.day ?? about?.day ?? today(trip.timeZone),
      payer: before?.payer ?? (trip.me ?? people[0])?.id ?? '',
      sharedBy:
        before?.shares.map((share) => share.participant) ??
        plan?.people ??
        people.map((person) => person.id),
      own:
        before && isUneven(before.shares)
          ? Object.fromEntries(
              before.shares.map(({ participant, minor }) => [
                participant,
                amountText(minor, before.currency),
              ]),
            )
          : undefined,
    }),
    read,
  );
  const { price, currency, day, payer, sharedBy, own } = layers.values;
  const amount = useChecked<HTMLInputElement>(price, (value) =>
    parseAmount(value, currency) ? null : t('error.amount', { example: '1280' }),
  );
  const [asked, setAsked] = useState(false);
  const shares = useRef<HTMLParagraphElement>(null);
  const minor = parseAmount(price, currency);
  const amounts =
    own &&
    Object.fromEntries(Object.entries(own).map(([id, text]) => [id, parseShare(text, currency)]));
  const split = minor ? splitShares(minor, sharedBy, amounts) : undefined;
  /** What is wrong with the shares. */
  const problem = !sharedBy.length
    ? t('error.sharedBy')
    : split?.left
      ? t(split.left > 0 ? 'form.left' : 'form.over', {
          amount: formats.money(Math.abs(split.left), currency),
        })
      : undefined;
  const save = async (title: string) => {
    setAsked(Boolean(problem));
    if (!amount.check() || !minor) return false;
    if (problem) {
      point(shares.current);
      return false;
    }
    return savePurchase(
      store,
      trip.zoneId,
      { title, minor, currency, day, payer, sharedBy, own: amounts },
      record,
    );
  };
  return { ...layers, trip, amount, minor, split, problem, asked, shares, save };
}

/** How much, and in which money. */
export function AmountFields({ form }: { form: ReturnType<typeof useExpense> }) {
  const t = useTranslations();
  const { values, set, isRead, trip, amount } = form;
  const { currency } = values;
  const currencies = useCurrencies([
    currency,
    trip.details.currency,
    homeCurrency(),
    ...trip.purchases.map((other) => other.payload.purchase.currency),
  ]);
  return (
    <div className="amount">
      <Took on={isRead('price')}>
        <TextField
          label={t('form.amount')}
          inputMode="decimal"
          autoComplete="off"
          {...amount.props}
          onChange={(event) => set({ price: event.target.value })}
        />
      </Took>
      <SelectField
        label={t('form.money')}
        value={currency}
        onValueChange={(currency) => set({ currency })}
        items={currencies}
      />
    </div>
  );
}

/** The fields of an expense. `children`, such as its name, stand between the amount and the day. */
export function ExpenseFields({
  form,
  children,
}: {
  form: ReturnType<typeof useExpense>;
  children?: ReactNode;
}) {
  const t = useTranslations();
  const region = useRegion();
  const formats = useFormats();
  const { values, set, isRead, trip, split, problem, asked, shares } = form;
  const { currency, day, payer, sharedBy, own } = values;
  const { people } = trip;
  return (
    <>
      <AmountFields form={form} />
      {children}
      <Took on={isRead('day')}>
        <DateField
          label={t('form.when')}
          value={day}
          onValueChange={(day) => set({ day })}
          locale={region}
          marked={trip.days.map((item) => item.day)}
        />
      </Took>
      {people.length > 1 && (
        <>
          <Choices label={t('form.payer')}>
            {people.map((person, index) => (
              <Chip
                key={person.id}
                pressed={payer === person.id}
                onPressedChange={() => set({ payer: person.id })}
              >
                <Face {...faceOf(person)} index={index} />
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
                  set({
                    sharedBy: on
                      ? [...sharedBy, person.id]
                      : sharedBy.filter((id) => id !== person.id),
                  })
                }
              >
                <Face {...faceOf(person)} index={index} />
                {person.payload.name}
              </Chip>
            ))}
          </Choices>
          {own && sharedBy.length > 0 && (
            <div className="shares">
              {people
                .filter(({ id }) => sharedBy.includes(id))
                .map(({ id, payload: { name } }) => {
                  const minor = split?.shares.find((share) => share.participant === id)?.minor;
                  return (
                    <TextField
                      key={id}
                      label={t('form.shareOf', { name })}
                      inputMode="decimal"
                      autoComplete="off"
                      // Until someone has an amount of their own, it is what the others leave.
                      value={own[id] ?? (minor === undefined ? '' : amountText(minor, currency))}
                      data-rest={own[id] === undefined || undefined}
                      onFocus={(event) => event.target.select()}
                      onChange={(event) => set({ own: { ...own, [id]: event.target.value } })}
                      onBlur={() => {
                        if (own[id]?.trim()) return;
                        const { [id]: _, ...others } = own;
                        set({ own: others });
                      }}
                    />
                  );
                })}
            </div>
          )}
          <div className="split">
            <p
              className="hint"
              role="status"
              ref={shares}
              data-problem={(problem && (asked || own)) || undefined}
            >
              {problem && (asked || own)
                ? problem
                : split && !own && !problem
                  ? t('form.each', {
                      amount: formats.money(split.shares.at(-1)!.minor, currency),
                    })
                  : '\u00a0'}
            </p>
            {(own || sharedBy.length > 1) && (
              <Button variant="ghost" onClick={() => set({ own: own ? undefined : {} })}>
                {/* As wide as the longer one, so the button stays where it was pressed. */}
                <span className="split-ways">
                  <span aria-hidden={!own || undefined}>{t('form.even')}</span>
                  <span aria-hidden={Boolean(own) || undefined}>{t('form.uneven')}</span>
                </span>
              </Button>
            )}
          </div>
        </>
      )}
    </>
  );
}
