import { useMemo } from 'react';
import { Button, toast } from '@tupa/controls';
import { settlementPreview } from '@tupa/schemas/settlement';
import type { CloudRecord } from '@tupa/schemas';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Empty } from '@tupa/app-web/parts';
import { useFormats } from '../app/format';
import { settle } from '../core/actions';
import type { PurchaseRecord, TripView } from '../core/model';
import { transfers, type Transfer } from '../core/money';
import { today } from '../core/time';

export function Money({
  trip,
  onOpen,
  onAdd,
}: {
  trip: TripView;
  onOpen: (purchase: PurchaseRecord) => void;
  onAdd: () => void;
}) {
  const t = useTranslations('money');
  const formats = useFormats();
  const store = useRecords();
  const { currency, budgetMinor } = trip.details;
  const nameOf = (id: string) =>
    trip.people.find((person) => person.id === id)?.payload.name ?? '?';

  const { main, others, owed } = useMemo(() => {
    const active = trip.repayments.filter((repayment) => !repayment.reversed);
    const totals = settlementPreview([...trip.purchases, ...active] as unknown as CloudRecord[]);
    const first = currency && totals.has(currency) ? currency : totals.keys().next().value;
    return {
      main: first
        ? { currency: first, spent: Number(totals.get(first)!.spendingMinor) }
        : undefined,
      others: [...totals].filter(([code]) => code !== first),
      owed: transfers(
        trip.purchases.map((record) => ({ id: record.id, purchase: record.payload.purchase })),
        active.map((record) => record.payload.repayment),
      ),
    };
  }, [trip, currency]);

  if (!main)
    return <Empty title={t('empty')} body={t('emptyBody')} action={t('add')} onAction={onAdd} />;

  const budget = budgetMinor && main.currency === currency ? budgetMinor : undefined;
  const left = budget === undefined ? 0 : budget - main.spent;
  const pay = async (transfer: Transfer) => {
    await settle(store, trip.zoneId, transfer, today(trip.timeZone));
    toast(t('settledNow'));
  };
  const byDay = Map.groupBy(trip.purchases, (record) => record.payload.purchase.day);

  return (
    <div className="money">
      <section className="spent">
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
          </>
        )}
        {others.length > 0 && (
          <p>
            {t('otherCurrency', {
              amounts: others
                .map(([code, total]) => formats.money(total.spendingMinor, code))
                .join('　'),
            })}
          </p>
        )}
      </section>

      {trip.people.length > 1 && (
        <section className="owed">
          {owed.length === 0 ? <p>{t('settled')}</p> : <h2 className="t-heading">{t('owing')}</h2>}
          {owed.map((transfer) => (
            <div key={`${transfer.from}${transfer.to}${transfer.currency}`} className="owed-row">
              <span>
                {t('owes', { from: nameOf(transfer.from), to: nameOf(transfer.to) })}
                <b className="t-num">{formats.money(transfer.minor, transfer.currency)}</b>
              </span>
              <Button variant="ghost" onClick={() => pay(transfer)}>
                {t('settle')}
              </Button>
            </div>
          ))}
        </section>
      )}

      {[...byDay].map(([day, records]) => (
        <section key={day} className="purchases">
          <h2 className="t-heading">
            {formats.relativeDay(day, trip.timeZone) ?? formats.longDay(day)}
          </h2>
          {records.map((record) => {
            const { purchase } = record.payload;
            return (
              <button key={record.id} type="button" className="line" onClick={() => onOpen(record)}>
                <span>
                  <b>{purchase.title}</b>
                  <small>
                    {purchase.payer && t('paidBy', { name: nameOf(purchase.payer) })}
                    {trip.people.length > 1 && `　${t('split', { count: purchase.shares.length })}`}
                  </small>
                </span>
                <span className="t-num">
                  {formats.money(purchase.totalMinor, purchase.currency)}
                </span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}
