import { useMemo } from 'react';
import { Button, Card, Icon, toast } from '@tupa/controls';
import { settlementPreview } from '@tupa/schemas/settlement';
import type { CloudRecord } from '@tupa/schemas';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Empty, Face } from '@tupa/app-web/parts';
import { useFormats } from '../app/format';
import { settle } from '../core/actions';
import { faceOf, type PurchaseRecord, type TripView } from '../core/model';
import { convert, totalIn, transfers, transfersIn, type Transfer } from '../core/money';
import { today } from '../core/time';
import { useTripRates } from './rates';

export function Money({
  trip,
  onOpen,
  onAdd,
  onSettleIn,
}: {
  trip: TripView;
  onOpen: (purchase: PurchaseRecord) => void;
  onAdd: () => void;
  onSettleIn: () => void;
}) {
  const t = useTranslations('money');
  const all = useTranslations();
  const formats = useFormats();
  const store = useRecords();
  const { currency, budgetMinor, settleCurrency } = trip.details;
  const { rateOf, needs, busy } = useTripRates(trip, settleCurrency);
  const nameOf = (id: string) =>
    trip.people.find((person) => person.id === id)?.payload.name ?? '?';

  const face = (id: string) => {
    const index = trip.people.findIndex((person) => person.id === id);
    const person = trip.people[index];
    return <Face {...(person ? faceOf(person) : { name: '?' })} index={index} />;
  };

  const { main, others, owed, unknown } = useMemo(() => {
    const active = trip.repayments.filter((repayment) => !repayment.reversed);
    const bills = trip.purchases.map((record) => ({
      id: record.id,
      purchase: record.payload.purchase,
    }));
    const each = transfers(
      bills,
      active.map((record) => record.payload.repayment),
    );
    if (settleCurrency) {
      const spent = totalIn(
        bills.map(({ purchase }) => purchase),
        settleCurrency,
        rateOf,
      );
      const together = transfersIn(each, bills, settleCurrency, rateOf);
      if (bills.length && spent !== undefined && together)
        return {
          main: { currency: settleCurrency, spent },
          others: [],
          owed: together,
          unknown: [],
        };
    }
    const totals = settlementPreview([...trip.purchases, ...active] as unknown as CloudRecord[]);
    const first = currency && totals.has(currency) ? currency : totals.keys().next().value;
    return {
      main: first
        ? { currency: first, spent: Number(totals.get(first)!.spendingMinor) }
        : undefined,
      others: [...totals].filter(([code]) => code !== first),
      owed: each,
      unknown: needs.filter(({ from, end }) => settleCurrency && !rateOf(from, end)),
    };
  }, [trip, currency, settleCurrency, rateOf, needs]);

  if (!main)
    return (
      <Card>
        {trip.readOnly ? (
          <Empty title={all('trip.nothingYet')} />
        ) : (
          <Empty title={t('empty')} body={t('emptyBody')} action={t('add')} onAction={onAdd} />
        )}
      </Card>
    );

  const now = today(trip.timeZone);
  /** The budget is in the money of the place, so it follows the total into another one. */
  const budgetIn = () => {
    if (!budgetMinor || !currency || main.currency === currency) return budgetMinor;
    const rate = settleCurrency && rateOf(currency, now);
    return rate ? convert(budgetMinor, currency, main.currency, rate) : undefined;
  };
  const budget = budgetIn() || undefined;
  const converted = main.currency === settleCurrency && needs.length > 0;
  const daysLeft = trip.days.filter(({ day }) => day >= now).length;
  /** What a day cost, when all of it was paid in one currency. */
  const sumOf = (records: PurchaseRecord[]) => {
    const all = records.map((record) => record.payload.purchase);
    const { currency: one } = all[0]!;
    if (all.some((purchase) => purchase.currency !== one)) return null;
    const total = all.reduce((sum, purchase) => sum + purchase.totalMinor, 0);
    return <span className="t-num">{formats.money(total, one)}</span>;
  };
  const left = budget === undefined ? 0 : budget - main.spent;
  const pay = async (transfer: Transfer) => {
    await settle(store, trip.zoneId, transfer, today(trip.timeZone));
    toast(t('settledNow'));
  };
  const byDay = Map.groupBy(trip.purchases, (record) => record.payload.purchase.day);

  return (
    <>
      <Card as="section" className="spent">
        <p>{t('spent')}</p>
        <strong className="t-num">{formats.money(main.spent, main.currency)}</strong>
        {budget !== undefined && (
          <>
            <div
              className="budget"
              role="img"
              aria-label={t('budget', { amount: formats.money(budget, main.currency) })}
              data-over={left < 0 || undefined}
            >
              <i style={{ width: `${Math.min(100, (main.spent / budget) * 100)}%` }} />
            </div>
            <p className="budget-text">
              <span>{t('budget', { amount: formats.money(budget, main.currency) })}</span>
              <span>
                {t(left < 0 ? 'over' : 'left', {
                  amount: formats.money(Math.abs(left), main.currency),
                })}
              </span>
            </p>
            {left > 0 && daysLeft > 1 && trip.phase.kind !== 'past' && (
              <p className="per-day">
                {t('perDay', {
                  amount: formats.money(Math.floor(left / daysLeft), main.currency),
                  count: daysLeft,
                })}
              </p>
            )}
          </>
        )}
        {converted && <p>{t('converted')}</p>}
        {others.length > 0 && (
          <p>
            {t('otherCurrency', {
              amounts: others
                .map(([code, total]) => formats.money(total.spendingMinor, code))
                .join('　'),
            })}
          </p>
        )}
      </Card>

      {(trip.people.length > 1 || others.length > 0 || settleCurrency) && (
        <Card as="section" className="owed">
          {trip.people.length > 1 &&
            (owed.length === 0 ? (
              <p>{t('settled')}</p>
            ) : (
              <h2 className="t-heading">{t('owing')}</h2>
            ))}
          {owed.map((transfer) => (
            <div key={`${transfer.from}${transfer.to}${transfer.currency}`} className="owed-row">
              <span className="a-faces">
                {face(transfer.from)}
                {face(transfer.to)}
              </span>
              <span>
                {t('owes', { from: nameOf(transfer.from), to: nameOf(transfer.to) })}
                <b className="t-num">{formats.money(transfer.minor, transfer.currency)}</b>
              </span>
              {!trip.readOnly && (
                <Button variant="ghost" onClick={() => pay(transfer)}>
                  {t('settle')}
                </Button>
              )}
            </div>
          ))}
          {unknown.length > 0 && !busy && (
            <p className="need-rate">
              {t('needRate', {
                currencies: unknown.map(({ from }) => from).join(formats.comma),
              })}
            </p>
          )}
          <button type="button" className="settle-in" disabled={trip.readOnly} onClick={onSettleIn}>
            <Icon name="coin" />
            <span>
              {settleCurrency ? t('settleIn', { currency: settleCurrency }) : t('settleOwn')}
            </span>
            <Icon name="right" />
          </button>
        </Card>
      )}

      {[...byDay].map(([day, records]) => (
        <Card as="section" key={day} className="purchases">
          <h2 className="t-heading">
            <span>{formats.relativeDay(day, trip.timeZone) ?? formats.longDay(day)}</span>
            {records.length > 1 && sumOf(records)}
          </h2>
          {records.map((record) => {
            const { purchase } = record.payload;
            return (
              <button key={record.id} type="button" className="line" onClick={() => onOpen(record)}>
                {trip.people.length > 1 && purchase.payer && face(purchase.payer)}
                <span>
                  <b>{purchase.title}</b>
                  <small>
                    {purchase.payer && <span>{t('paidBy', { name: nameOf(purchase.payer) })}</span>}{' '}
                    {trip.people.length > 1 && (
                      <span>{t('split', { count: purchase.shares.length })}</span>
                    )}
                  </small>
                </span>
                <span className="t-num">
                  {formats.money(purchase.totalMinor, purchase.currency)}
                </span>
              </button>
            );
          })}
        </Card>
      ))}
    </>
  );
}
