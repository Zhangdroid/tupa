import { Button, Card, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import type { ReactNode } from 'react';
import type { TripViewName } from '../app/dock';
import { useFormats } from '../app/format';
import { openingDay, openNights, type TripView } from '../core/model';
import { transfers } from '../core/money';
import { useForms } from '../forms/sheets';

/**
 * The one thing that is still open: days without a plan before the trip, nothing ahead while it
 * lasts, and who owes what once it is over. Then the next one can begin with this one.
 */
export function NextCard({ trip, onTurn }: { trip: TripView; onTurn: (to: TripViewName) => void }) {
  const t = useTranslations('trip');
  const { phase, next } = trip;
  const open = useForms();
  const add = (day: string | undefined) =>
    !trip.readOnly && (
      <Button variant="ghost" onClick={() => open({ kind: 'stop', trip, day })}>
        {t('addPlan')}
      </Button>
    );
  const card = (children: ReactNode) => <Card className="next-card">{children}</Card>;

  // The greeting counts the days, and the first plan stands right below. What is left are open days.
  if (phase.kind === 'upcoming') {
    const { startDay = '', endDay = startDay } = trip.details;
    const free = trip.days.filter(
      ({ day, stops }) => !stops.length && day >= startDay && day <= endDay,
    );
    const nights = openNights(trip);
    if (!free[0] && !nights[0]) return null;
    return card(
      <>
        {free[0] && (
          <div className="next-open">
            <b>{t('openDays', { count: free.length })}</b>
            {add(free[0].day)}
          </div>
        )}
        {nights[0] && (
          <div className="next-open">
            <b>{t('openNights', { count: nights.length })}</b>
            {!trip.readOnly && (
              <Button
                variant="ghost"
                onClick={() => open({ kind: 'add', trip, day: nights[0], as: 'stay' })}
              >
                {t('addStay')}
              </Button>
            )}
          </div>
        )}
      </>,
    );
  }
  // The greeting names what comes next, and it stands out among the days themselves.
  if (phase.kind === 'now' && next) return null;
  if (phase.kind === 'now')
    return card(
      <div className="next-open">
        <b>{t(trip.days.some(({ stops }) => stops.length) ? 'nothingNext' : 'nothingYet')}</b>
        {add(openingDay(trip))}
      </div>,
    );
  if (phase.kind !== 'past') return null;
  return (
    <>
      {trip.people.length > 1 &&
        trip.purchases.length > 0 &&
        card(<Debts trip={trip} onTurn={onTurn} />)}
      <Button
        variant="ghost"
        className="to-calendar"
        onClick={() => open({ kind: 'trip', like: trip })}
      >
        <Icon name="plus" />
        {t('onceMore')}
      </Button>
    </>
  );
}

function Debts({ trip, onTurn }: { trip: TripView; onTurn: (to: TripViewName) => void }) {
  const t = useTranslations();
  const formats = useFormats();
  const me = trip.me?.id;
  const owed = transfers(
    trip.purchases.map((record) => ({ id: record.id, purchase: record.payload.purchase })),
    trip.repayments.filter(({ reversed }) => !reversed).map(({ payload }) => payload.repayment),
  );
  const mine = owed.filter(({ from, to }) => from === me || to === me);
  return (
    <div className="next-open">
      <span>
        {mine.map((transfer) => (
          <b key={`${transfer.from}${transfer.to}${transfer.currency}`}>
            {t(transfer.to === me ? 'trip.owedToYou' : 'trip.youOwe', {
              amount: formats.money(transfer.minor, transfer.currency),
            })}
          </b>
        ))}
        {!mine.length && <b>{t(owed.length ? 'money.owing' : 'money.settled')}</b>}
      </span>
      {owed.length > 0 && (
        <Button variant="ghost" onClick={() => onTurn('money')}>
          {t('trip.seeMoney')}
        </Button>
      )}
    </div>
  );
}
