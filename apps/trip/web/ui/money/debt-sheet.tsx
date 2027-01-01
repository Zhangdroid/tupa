import { Sheet } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { useFormats } from '../format';
import type { PurchaseRecord, TripView } from '../../core/model';
import type { Transfer } from '../../core/money';
import { useBetween, useSettled } from './settled';

/** Two people and the currency of what is between them. */
export type Between = Pick<Transfer, 'from' | 'to' | 'currency'>;

/** The expenses that one line of who owes whom comes from. */
export function DebtSheet({
  open,
  onClose,
  trip,
  debt,
  onOpen,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  debt: Between;
  onOpen: (purchase: PurchaseRecord) => void;
}) {
  const t = useTranslations('money');
  const formats = useFormats();
  const between = useBetween(trip);
  const { owed } = useSettled(trip);
  // An expense that changes while this is open may turn the debt around, or end it.
  const pair = [debt.from, debt.to];
  const now = owed.find(
    ({ from, to, currency }) =>
      currency === debt.currency && pair.includes(from) && pair.includes(to),
  );
  const rows = (now?.repayments ?? [])
    .flatMap((part) => {
      const record = trip.purchases.find(({ id }) => id === part.purchaseId);
      return record ? [{ part, record, purchase: record.payload.purchase }] : [];
    })
    .toSorted((a, b) => b.purchase.day.localeCompare(a.purchase.day));
  const { from, to } = now ?? debt;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={between(from, to, ['owes', 'youOwe', 'owesYou'])}
    >
      <div className="debt">
        <p>
          <strong className="t-num">
            {now ? formats.money(now.minor, now.currency) : t('settled')}
          </strong>
          {now && rows.some(({ part }) => part.currency !== now.currency) && (
            <span>{t('converted')}</span>
          )}
        </p>
        <div className="purchases">
          {rows.map(({ part, record, purchase }) => (
            <button key={record.id} type="button" className="line" onClick={() => onOpen(record)}>
              <span>
                <b>{purchase.title}</b>
                <small>
                  <span>
                    {formats.relativeDay(purchase.day, trip.timeZone) ?? formats.day(purchase.day)}
                  </span>{' '}
                  <span>
                    {t('ofTotal', {
                      amount: formats.money(purchase.totalMinor, purchase.currency),
                    })}
                  </span>
                </small>
              </span>
              <span className="t-num">
                {/* What goes the other way makes it smaller. */}
                {part.from === from ? '' : '−'}
                {formats.money(part.minor, part.currency)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
