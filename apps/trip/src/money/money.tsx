import { useOwnLook } from '@tupa/account/react';
import { type CSSProperties, useMemo, useRef } from 'react';
import { Button, Card, Icon, hideToast, toast } from '@tupa/controls';
import { settlementPreview } from '@tupa/schemas/settlement';
import type { CloudRecord } from '@tupa/schemas';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Empty, Face, isOwnWord } from '@tupa/app-web/parts';
import { useFormats } from '../app/format';
import { settle, takeBack } from '../core/actions';
import { faceOf, type PurchaseRecord, type TripView } from '../core/model';
import {
  convert,
  repaid,
  shareIn,
  standing,
  totalIn,
  transfers,
  transfersIn,
  type Transfer,
} from '../core/money';
import { papersOf } from '../core/papers';
import { daysBetween, today } from '../core/time';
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
  const look = useOwnLook();
  const { currency, budgetMinor, settleCurrency } = trip.details;
  const paid = useRef(0);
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
  const { startDay, endDay = startDay } = trip.details;
  const length = startDay ? daysBetween(startDay, endDay!) + 1 : 0;
  const daysLeft = trip.days.filter(({ day }) => day >= now).length;
  /** What a day cost, when all of it was paid in one currency. */
  const sumOf = (records: PurchaseRecord[]) => {
    const all = records.map((record) => record.payload.purchase);
    const { currency: one } = all[0]!;
    if (all.some((purchase) => purchase.currency !== one)) return null;
    const total = all.reduce((sum, purchase) => sum + purchase.totalMinor, 0);
    return <span className="t-num">{formats.money(total, one)}</span>;
  };
  /** What the person who reads owes of one expense, or among how many it is split. */
  const part = ({ shares, currency }: PurchaseRecord['payload']['purchase']) => {
    const own = shares.find(({ participant }) => participant === trip.me?.id);
    return own && shares.length > 1
      ? t('yourShare', { amount: formats.money(own.minor, currency) })
      : t('split', { count: shares.length });
  };
  const left = budget === undefined ? 0 : budget - main.spent;
  const total = formats.money(main.spent, main.currency);
  const pay = async (transfer: Transfer) => {
    // The next line moves up to where the finger still is.
    if (Date.now() - paid.current < 350) return;
    paid.current = Date.now();
    try {
      const payments = await settle(store, trip.zoneId, transfer, now);
      // Its button is gone. Whoever uses the keyboard goes on with the next one.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body)
          document.querySelector<HTMLElement>('.owed button')?.focus({ preventScroll: true });
      });
      toast(t('settledNow'), {
        onUndo: () => void takeBack(store, trip.zoneId, payments, now),
      });
    } catch {
      toast(all('common.saveFailed'));
    }
  };
  const me = trip.me?.id;
  const shared = trip.people.length > 1;
  const share =
    me && shared
      ? shareIn(
          trip.purchases.map((record) => record.payload.purchase),
          me,
          main.currency,
          settleCurrency ? rateOf : undefined,
        )
      : undefined;
  const mine = me ? standing(owed, me) : [];
  const isMine = ({ from, to }: Transfer) => from === me || to === me;
  const paidBack = repaid(trip.repayments.filter(({ reversed }) => !reversed));
  /** A sentence about two people, which speaks to the person who reads it. */
  const between = (
    from: string,
    to: string,
    [others, fromMe, toMe]: [
      'owes' | 'repaidTo',
      'youOwe' | 'repaidByYou',
      'owesYou' | 'repaidToYou',
    ],
  ) => t(from === me ? fromMe : to === me ? toMe : others, { from: nameOf(from), to: nameOf(to) });
  /** Who owes whom, for those who do not use Tupa. They would not know who “you” or “Me” is. */
  const nameForAll = (id: string) => {
    const name = nameOf(id);
    return id === me && isOwnWord(name) ? look.name || name : name;
  };
  const canSend = 'share' in navigator;
  const send = async () => {
    const text = [
      trip.title,
      ...owed.map(({ from, to, minor, currency }) =>
        t('debt', {
          from: nameForAll(from),
          to: nameForAll(to),
          amount: formats.money(minor, currency),
        }),
      ),
    ].join('\n');
    try {
      if (canSend) return await navigator.share({ text });
    } catch (error) {
      // Closing the share sheet is an answer too.
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
    await navigator.clipboard.writeText(text);
    toast(all('stop.copied'));
  };
  const byDay = Map.groupBy(trip.purchases, (record) => record.payload.purchase.day);

  return (
    <>
      <Card as="section" className="spent">
        <p>{t('spent')}</p>
        <strong className="t-num" style={{ '--letters': total.length } as CSSProperties}>
          {total}
        </strong>
        {others.length > 0 && (
          <p className="your-share">
            {t('otherCurrency', {
              amounts: others
                .map(([code, total]) => formats.money(total.spendingMinor, code))
                .join(' + '),
            })}
          </p>
        )}
        {share !== undefined && (
          <p className="your-share">
            {t('yourShare', { amount: formats.money(share, main.currency) })}
          </p>
        )}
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
        {trip.phase.kind === 'past' && length > 1 && (
          <p>
            {t('aDay', { amount: formats.money(Math.round(main.spent / length), main.currency) })}
          </p>
        )}
        {converted && <p>{t('converted')}</p>}
      </Card>

      {(shared || others.length > 0 || settleCurrency) && (
        <Card as="section" className="owed">
          {shared && (
            <h2 className="t-heading">
              {mine.length
                ? // One line for what comes in and one for what goes out, in any number of currencies.
                  (['owedToYou', 'youOwe'] as const).map((way) => {
                    const sums = mine.filter(([, minor]) => minor > 0 === (way === 'owedToYou'));
                    const amount = sums
                      .map(([code, minor]) => formats.money(Math.abs(minor), code))
                      .join(' + ');
                    return amount && <span key={way}>{all(`trip.${way}`, { amount })}</span>;
                  })
                : t(owed.length ? 'owing' : 'settled')}
            </h2>
          )}
          {owed
            // What the person who reads has to do or to get comes first.
            .toSorted((a, b) => Number(isMine(b)) - Number(isMine(a)))
            .map((transfer) => (
              <div key={`${transfer.from}${transfer.to}${transfer.currency}`} className="owed-row">
                <span className="a-faces">
                  {face(transfer.from)}
                  {face(transfer.to)}
                </span>
                <span>
                  {between(transfer.from, transfer.to, ['owes', 'youOwe', 'owesYou'])}
                  <b className="t-num">{formats.money(transfer.minor, transfer.currency)}</b>
                </span>
                {!trip.readOnly && <Button onClick={() => pay(transfer)}>{t('settle')}</Button>}
              </div>
            ))}
          {unknown.length > 0 && !busy && (
            <p className="need-rate">
              {t('needRate', {
                currencies: unknown.map(({ from }) => from).join(formats.comma),
              })}
            </p>
          )}
          {shared && owed.length > 0 && (
            <button type="button" className="settle-in" onClick={() => void send()}>
              <Icon name="share" />
              <span>{t(canSend ? 'sendDebts' : 'copyDebts')}</span>
              <Icon name="right" />
            </button>
          )}
          <button type="button" className="settle-in" disabled={trip.readOnly} onClick={onSettleIn}>
            <Icon name="coin" />
            <span>
              {settleCurrency
                ? t('settleIn', { currency: settleCurrency })
                : t(others.length ? 'settleOne' : 'converter')}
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
                {shared && purchase.payer && face(purchase.payer)}
                <span>
                  <b>{purchase.title}</b>
                  <small>
                    {shared && purchase.payer && (
                      <span>
                        {purchase.payer === me
                          ? t('paidByMe')
                          : t('paidBy', { name: nameOf(purchase.payer) })}
                      </span>
                    )}{' '}
                    {shared && <span>{part(purchase)}</span>}
                    {papersOf(trip, record.id).length > 0 && (
                      <span>
                        <Icon name="receipt" />
                        <span className="unseen">{all('money.hasReceipt')}</span>
                      </span>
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

      {paidBack.length > 0 && (
        <Card as="section" className="purchases">
          <h2 className="t-heading">{t('repaid')}</h2>
          {paidBack.map(({ key, from, to, currency, minor, day, records }) => (
            <div key={key} className="line">
              <span className="a-faces">
                {face(from)}
                {face(to)}
              </span>
              <span>
                <b>{between(from, to, ['repaidTo', 'repaidByYou', 'repaidToYou'])}</b>
                <small>{formats.relativeDay(day, trip.timeZone) ?? formats.day(day)}</small>
              </span>
              <span className="t-num">{formats.money(minor, currency)}</span>
              {!trip.readOnly && (
                <button
                  type="button"
                  className="quiet"
                  aria-label={t('takeBack', { amount: formats.money(minor, currency) })}
                  onClick={() => {
                    // It would still say that this is paid, and offer to undo it.
                    hideToast();
                    void takeBack(
                      store,
                      trip.zoneId,
                      records.map(({ id, payload: { repayment } }) => ({ id, repayment })),
                      now,
                    );
                  }}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
