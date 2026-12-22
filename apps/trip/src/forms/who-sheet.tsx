import { Icon, Sheet, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Face } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { useOwnLook } from '@tupa/account/react';
import { useSelf } from '../app/trips';
import { faceOf, type PersonRecord, type TripView } from '../core/model';

/**
 * Someone who has just joined says which of the people they are, so that plans and debts are theirs.
 * One tap answers it.
 */
export function WhoSheet({
  open,
  onClose,
  trip,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
}) {
  const t = useTranslations('who');
  const store = useRecords();
  const self = useSelf();
  const { name = '' } = useOwnLook();
  const free = trip.people.filter(({ payload }) => !payload.member);
  const be = async (person?: PersonRecord) => {
    const { patch, ...file } = await self(person);
    try {
      await store.write(trip.zoneId, [
        person
          ? {
              kind: 'update',
              id: person.id,
              // The name that the others know them by stays.
              patch: { ...patch, name: person.payload.name },
              ...file,
            }
          : { kind: 'create', type: 'tupa.participant', payload: { name, ...patch }, ...file },
      ]);
      onClose();
      toast(t('welcome', { name: person?.payload.name ?? name }));
    } catch {
      toast(t('failed'));
    }
  };
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('title')}>
      <p className="a-form-note">{t('body', { title: trip.title })}</p>
      <div className="who">
        {free.map((person) => (
          <button key={person.id} type="button" onClick={() => void be(person)}>
            <Face {...faceOf(person)} index={trip.people.indexOf(person)} />
            <b>{person.payload.name}</b>
            <Icon name="right" />
          </button>
        ))}
        <button type="button" onClick={() => void be()}>
          <Face name={name} own />
          <span>
            <b>{name}</b>
            <small>{t('new')}</small>
          </span>
          <Icon name="right" />
        </button>
      </div>
    </Sheet>
  );
}
