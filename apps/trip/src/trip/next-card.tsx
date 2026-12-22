import { Button, Card, Icon } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import type { ReactNode } from 'react';
import type { TripViewName } from '../app/dock';
import { useNow } from '../app/clock';
import { useFormats } from '../app/format';
import { mapLinks } from '../core/maps';
import { openingDay, type Stop, type TripView } from '../core/model';
import { transfers } from '../core/money';
import { today } from '../core/time';
import { useForms } from '../forms/sheets';
import { StopMark } from '../plan/sight';

/**
 * The one thing that matters now: how long until the trip begins, what comes next while it lasts,
 * and who owes what once it is over.
 */
export function NextCard({ trip, onTurn }: { trip: TripView; onTurn: (to: TripViewName) => void }) {
  const t = useTranslations('trip');
  const { phase, next } = trip;
  const open = useForms();
  const add = (day: string | undefined) => (
    <Button variant="ghost" onClick={() => open({ kind: 'stop', trip, day })}>
      {t('addPlan')}
    </Button>
  );
  const card = (children: ReactNode) => <Card className="next-card">{children}</Card>;

  if (phase.kind === 'upcoming') {
    const { startDay = '', endDay = startDay } = trip.details;
    const free = trip.days.filter(
      ({ day, stops }) => !stops.length && day >= startDay && day <= endDay,
    );
    return card(
      <>
        <strong className="t-num">{t('countdown', { days: phase.days })}</strong>
        {next && <Up trip={trip} stop={next} label={t('firstPlan')} />}
        <div className="next-open">
          <span>{t('openDays', { count: free.length })}</span>
          {free[0] && add(free[0].day)}
        </div>
      </>,
    );
  }
  if (phase.kind === 'now')
    return card(
      next ? (
        <Up trip={trip} stop={next} />
      ) : (
        <div className="next-open">
          <b>{t('nothingNext')}</b>
          {add(openingDay(trip))}
        </div>
      ),
    );
  if (phase.kind === 'past' && trip.people.length > 1 && trip.purchases.length)
    return card(<Debts trip={trip} onTurn={onTurn} />);
  return null;
}

function Up({ trip, stop, label }: { trip: TripView; stop: Stop; label?: string }) {
  const t = useTranslations();
  const formats = useFormats();
  const open = useForms();
  const now = useNow();
  const { payload } = stop.record;
  const { place, latitude, kind } = payload.itineraryV1;
  const near = trip.destinations[0]?.name;
  const journey = kind === 'flight' || kind === 'train';
  return (
    <div className="next-up">
      <button type="button" onClick={() => open({ kind: 'view', trip, view: stop })}>
        <StopMark stop={stop} />
        <span>
          <small>
            {label ?? t(Date.parse(payload.start) <= now ? 'trip.nowOn' : 'trip.upNext')}
          </small>
          <b>{payload.title}</b>
          <small>
            {[
              stop.day === today(trip.timeZone)
                ? undefined
                : (formats.relativeDay(stop.day, trip.timeZone) ?? formats.day(stop.day)),
              payload.anytime ? t('trip.anytime') : formats.start(stop.record),
              place === payload.title ? undefined : place,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </span>
      </button>
      {!journey && (place || latitude !== undefined) && (
        <a
          className="stop-go"
          href={mapLinks(stop.record, near).google}
          target="_blank"
          rel="noreferrer"
          aria-label={t('stop.directions', { title: payload.title })}
        >
          <Icon name="directions" />
        </a>
      )}
    </div>
  );
}

/** The first person is the one who made the trip. */
function Debts({ trip, onTurn }: { trip: TripView; onTurn: (to: TripViewName) => void }) {
  const t = useTranslations();
  const formats = useFormats();
  const me = trip.people[0]?.id;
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
