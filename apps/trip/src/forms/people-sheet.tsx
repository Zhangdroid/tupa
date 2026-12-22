import { Button, Icon, Sheet, TextField, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Face } from '@tupa/app-web/parts';
import { useRecords } from '@tupa/app-web/records';
import { useState } from 'react';
import type { PersonRecord, TripView } from '../core/model';

/** Who comes along. A name can be changed in place. */
export function PeopleSheet({
  open,
  onClose,
  trip,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
}) {
  const t = useTranslations();
  const store = useRecords();
  const [name, setName] = useState('');
  const add = async () => {
    const next = name.trim();
    if (!next) return;
    setName('');
    try {
      await store.write(trip.zoneId, [
        { kind: 'create', type: 'tupa.participant', payload: { name: next } },
      ]);
    } catch {
      setName(next);
      toast(t('common.saveFailed'));
    }
  };
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t('form.people')}>
      <div className="people">
        {trip.people.map((person, index) => (
          <Person key={person.id} trip={trip} person={person} index={index} />
        ))}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <Face name={name || '+'} index={trip.people.length} />
          <TextField
            label={t('form.addPerson')}
            value={name}
            maxLength={80}
            autoComplete="off"
            enterKeyHint="done"
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" disabled={!name.trim()}>
            {t('common.add')}
          </Button>
        </form>
      </div>
    </Sheet>
  );
}

function Person({ trip, person, index }: { trip: TripView; person: PersonRecord; index: number }) {
  const t = useTranslations();
  const store = useRecords();
  const [name, setName] = useState(person.payload.name);
  const expenses = trip.purchases.filter(({ payload: { purchase } }) =>
    [purchase.payer, ...(purchase.payers ?? []), ...purchase.shares].some(
      (one) => (typeof one === 'object' ? one.participant : one) === person.id,
    ),
  ).length;
  const rename = async () => {
    const next = name.trim();
    if (!next) return setName(person.payload.name);
    if (next === person.payload.name) return;
    try {
      await store.write(trip.zoneId, [{ kind: 'update', id: person.id, patch: { name: next } }]);
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const remove = async () => {
    await store.write(trip.zoneId, [{ kind: 'remove', id: person.id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id: person.id }]),
    });
  };
  return (
    <div className="people-one">
      <Face name={name} index={index} />
      <TextField
        label={t('people.expenses', { count: expenses })}
        aria-label={t('people.name')}
        value={name}
        maxLength={80}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => setName(event.target.value)}
        onBlur={() => void rename()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
        }}
      />
      {/* An expense needs its people, and a trip needs one. */}
      {!expenses && trip.people.length > 1 && (
        <button
          type="button"
          className="quiet"
          aria-label={t('form.remove', { name })}
          onClick={() => void remove()}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}
