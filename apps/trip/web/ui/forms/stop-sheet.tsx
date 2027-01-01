import { Button, Icon, Sheet, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Linked } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { type ReactNode, useState } from 'react';
import { useFormats } from '../format';
import { moveStop, saveStop, type Undo } from '../../core/actions';
import { mapLinks } from '../../core/maps';
import { addDays, daysBetween } from '../../core/time';
import { expenseOf, kindOf, type Stop, type TripView } from '../../core/model';
import { DayChoice, daysToChoose } from '../plan/day-choice';
import { showPlan } from '../plan/day-rail';
import { OnFoot } from '../plan/on-foot';
import { Destinations, Sight } from '../plan/sight';
import { AddPaper, Papers } from './papers';
import type { FormRequest } from './sheets';

/** Everything about one plan, to read on the way: when, where, how to get there and the booking. */
export function StopSheet({
  open,
  onClose,
  trip,
  view: stop,
  onEdit,
  onAddCost,
  show,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  view: Stop;
  onEdit: () => void;
  onAddCost: () => void;
  show: (request: FormRequest) => void;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const store = useRecords();
  const { payload } = stop.record;
  const details = payload.itineraryV1;
  const end = formats.end(stop.record);
  const later = !!stop.endDay && stop.endDay !== stop.day;
  const maps = mapLinks(stop.record, trip.destinations[0]?.name);
  const people = details.people
    ? trip.people.filter((person) => details.people!.includes(person.id))
    : [];
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast(t('stop.copied'));
  };
  const [moving, setMoving] = useState(false);
  const change = async (work: () => Promise<Undo>, done: string) => {
    onClose();
    try {
      const undo = await work();
      toast(done, { onUndo: () => void undo() });
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const move = async (day: string) => {
    // A stay keeps its nights, so its last day moves too.
    const { startDay, endDay = startDay } = trip.details;
    const until =
      stop.endDay && stop.endDay > stop.day
        ? addDays(day, daysBetween(stop.day, stop.endDay))
        : undefined;
    const outside = startDay && (day < startDay || (until ?? day) > endDay!) && t('trip.outside');
    await change(
      () => moveStop(store, trip, stop, day),
      [t('stop.moved', { day: until ? formats.range(day, until) : formats.day(day) }), outside]
        .filter(Boolean)
        .join('\u00a0· '),
    );
    // Whoever moves a plan sees where it went.
    showPlan(stop.record.id);
  };
  const shelve = () =>
    change(async () => {
      const { title } = payload;
      const { place, notes } = details;
      const { undo } = await saveStop(
        store,
        trip,
        { title, kind: kindOf(details.kind), day: undefined, time: undefined, place, notes },
        { stop: stop.record },
      );
      return undo;
    }, t('stop.isIdea'));

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={payload.title}
      {...(trip.readOnly
        ? {}
        : {
            footer: (
              <div className="stop-actions">
                <Button onClick={onAddCost}>
                  {t(
                    expenseOf(trip, stop)
                      ? 'stop.seeExpense'
                      : details.price
                        ? 'stop.addPrice'
                        : 'stop.addCost',
                  )}
                </Button>
                <Button onClick={onEdit}>{t('common.edit')}</Button>
              </div>
            ),
          })}
    >
      <dl className="stop-facts">
        <Fact icon={<Icon name="clock" />} label={t('form.time')}>
          <b>
            {payload.anytime
              ? t('trip.anytime')
              : [formats.start(stop.record), !later && end].filter(Boolean).join(' – ')}
          </b>
          <small>
            {formats.longDay(stop.day)}
            {later && end && (
              <>
                <br />
                {t('stop.untilDay', { day: formats.longDay(stop.endDay!), time: end })}
              </>
            )}
          </small>
        </Fact>
        {details.status && (
          <Fact icon={<Icon name="check" />} label={t('form.status')}>
            <b>{t(`status.${details.status}`)}</b>
          </Fact>
        )}
        {(details.number || details.seat || details.carrier) && (
          <Fact icon={<Icon name="ticket" />} label={t('form.number')}>
            {(details.number || details.carrier) && (
              <b>{[details.carrier, details.number].filter(Boolean).join(' ')}</b>
            )}
            {details.seat && (
              <small>
                {t('form.seat')} {details.seat}
              </small>
            )}
          </Fact>
        )}
        {details.room && (
          <Fact icon={<Icon name="key" />} label={t('form.room')}>
            <b>{details.room}</b>
          </Fact>
        )}
        {details.price && (
          <Fact icon={<Icon name="coin" />} label={t('form.price')}>
            <b className="t-num">{formats.money(details.price.minor, details.price.currency)}</b>
            {details.provider && <small>{details.provider}</small>}
          </Fact>
        )}
        {details.confirmation && (
          <Fact icon={<Icon name="receipt" />} label={t('form.confirmation')}>
            <button
              type="button"
              aria-label={t('stop.copy', { text: details.confirmation })}
              onClick={() => void copy(details.confirmation!)}
            >
              <b className="t-num">{details.confirmation}</b>
              <span>{t('stop.copyShort')}</span>
            </button>
            <small>{t('form.confirmation')}</small>
            {details.provider && !details.price && <small>{details.provider}</small>}
          </Fact>
        )}
        {details.place && (
          <Fact icon={<Icon name="pin" />} label={t('form.place')}>
            <b>{details.place}</b>
            {details.address && <small>{details.address}</small>}
          </Fact>
        )}
        {details.provider && !details.price && !details.confirmation && (
          <Fact icon={<Icon name="receipt" />} label={t('form.provider')}>
            <b>{details.provider}</b>
          </Fact>
        )}
        {people.length > 0 && (
          <Fact icon={<Icon name="talk" />} label={t('form.who')}>
            <b>{people.map((person) => person.payload.name).join('　')}</b>
          </Fact>
        )}
        {details.notes && (
          <Fact icon={<Icon name="notebook" />} label={t('form.notes')}>
            <span>
              <Linked>{details.notes}</Linked>
            </span>
          </Fact>
        )}
      </dl>
      <Papers trip={trip} plan={stop.record.id} show={show} />
      <OnFoot trip={trip} stop={stop} />
      <nav className="stop-links">
        <a href={maps.google} target="_blank" rel="noreferrer">
          <Icon name="directions" />
          {t('stop.google')}
        </a>
        <a href={maps.apple} target="_blank" rel="noreferrer">
          <Icon name="directions" />
          {t('stop.apple')}
        </a>
        {details.link && (
          <a href={details.link} target="_blank" rel="noreferrer">
            <Icon name="ticket" />
            {t('stop.openLink')}
          </a>
        )}
        {!trip.readOnly && <AddPaper trip={trip} plan={stop.record.id} />}
        {!trip.readOnly && (
          <button type="button" aria-expanded={moving} onClick={() => setMoving(!moving)}>
            <Icon name="calendar" />
            {t('stop.move')}
          </button>
        )}
      </nav>
      {moving && (
        <div className="stop-moves">
          <DayChoice
            days={daysToChoose(trip).filter(({ day }) => day !== stop.day)}
            onChoose={(day) => void move(day)}
          />
          <button type="button" onClick={() => void shelve()}>
            <Icon name="idea" />
            {t('stop.toIdeas')}
          </button>
        </div>
      )}
      <Destinations value={trip.destinations}>
        <Sight stop={stop} />
      </Destinations>
    </Sheet>
  );
}

const Fact = ({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) => (
  <div>
    <dt>
      <span className="stop-mark">{icon}</span>
      <span className="unseen">{label}</span>
    </dt>
    <dd>{children}</dd>
  </div>
);
