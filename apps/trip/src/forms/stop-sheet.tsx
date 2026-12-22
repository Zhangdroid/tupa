import { Button, Icon, Sheet, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import type { ReactNode } from 'react';
import { useFormats } from '../app/format';
import type { Stop, TripView } from '../core/model';

/** Where to go for directions. A position is exact, a name is what the person wrote. */
function mapLinks({ record: { payload } }: Stop, near: string | undefined) {
  const { place, address, latitude, longitude } = payload.itineraryV1;
  const words = [place ?? payload.title, address ?? near].filter(Boolean).join(', ');
  const exact = latitude !== undefined && longitude !== undefined;
  const to = encodeURIComponent(exact ? `${latitude},${longitude}` : words);
  return {
    apple: `https://maps.apple.com/?daddr=${to}${exact ? `&q=${encodeURIComponent(words)}` : ''}`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${to}`,
  };
}

/** Everything about one plan, to read on the way: when, where, how to get there and the booking. */
export function StopSheet({
  open,
  onClose,
  trip,
  view: stop,
  onEdit,
  onAddCost,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  view: Stop;
  onEdit: () => void;
  onAddCost: () => void;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const { payload } = stop.record;
  const details = payload.itineraryV1;
  const end = formats.end(stop.record);
  const maps = mapLinks(stop, trip.destinations[0]?.name);
  const people = details.people
    ? trip.people.filter((person) => details.people!.includes(person.id))
    : [];
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast(t('stop.copied'));
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={payload.title}
      footer={
        <div className="stop-actions">
          <Button onClick={onAddCost}>{t('stop.addCost')}</Button>
          <Button variant="primary" onClick={onEdit}>
            {t('common.edit')}
          </Button>
        </div>
      }
    >
      <dl className="stop-facts">
        <Fact icon={<Icon name="clock" />} label={t('form.time')}>
          <b>
            {[
              formats.longDay(stop.day),
              payload.anytime ? t('trip.anytime') : formats.start(stop.record),
            ].join('　')}
          </b>
          {end && (
            <small>
              {stop.endDay && stop.endDay !== stop.day
                ? t('stop.untilDay', { day: formats.longDay(stop.endDay), time: end })
                : t('trip.until', { time: end })}
            </small>
          )}
        </Fact>
        {details.status && (
          <Fact icon={<Icon name="check" />} label={t('form.status')}>
            <b>{t(`status.${details.status}`)}</b>
          </Fact>
        )}
        {(details.number || details.seat) && (
          <Fact icon={<Icon name="ticket" />} label={t('form.number')}>
            {details.number && <b>{details.number}</b>}
            {details.seat && (
              <small>
                {t('form.seat')} {details.seat}
              </small>
            )}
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
            </button>
          </Fact>
        )}
        {details.place && (
          <Fact icon={<Icon name="pin" />} label={t('form.place')}>
            <b>{details.place}</b>
            {details.address && <small>{details.address}</small>}
          </Fact>
        )}
        {people.length > 0 && (
          <Fact icon={<Icon name="talk" />} label={t('form.who')}>
            <b>{people.map((person) => person.payload.name).join('　')}</b>
          </Fact>
        )}
        {details.notes && (
          <Fact icon={<Icon name="notebook" />} label={t('form.notes')}>
            <span>{details.notes}</span>
          </Fact>
        )}
      </dl>
      <nav className="stop-links">
        <a href={maps.apple} target="_blank" rel="noreferrer">
          <Icon name="directions" />
          {t('stop.apple')}
        </a>
        <a href={maps.google} target="_blank" rel="noreferrer">
          <Icon name="directions" />
          {t('stop.google')}
        </a>
        {details.link && (
          <a href={details.link} target="_blank" rel="noreferrer">
            <Icon name="ticket" />
            {t('stop.openLink')}
          </a>
        )}
      </nav>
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
