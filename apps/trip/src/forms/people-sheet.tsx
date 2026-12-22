import { faces } from '@tupa/account/react';
import { Button, Icon, IconChoice, Sheet, TextField, toast } from '@tupa/controls';
import { useTranslations } from '@tupa/app-web/i18n';
import { Face } from '@tupa/app-web/parts';
import { prepareFace } from '@tupa/app-web/photo';
import type { Payload } from '@tupa/schemas';
import { useRecords } from '@tupa/app-web/records';
import { useRef, useState } from 'react';
import { faceOf, type PersonRecord, type TripView } from '../core/model';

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
  const [dressing, setDressing] = useState(false);
  const files = useRef<HTMLInputElement>(null);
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
  const look = async (write: { patch: Payload; unset?: string[]; file?: Blob }) => {
    try {
      await store.write(trip.zoneId, [{ kind: 'update', id: person.id, ...write }]);
    } catch {
      toast(t('common.saveFailed'));
    }
  };
  const { emoji, assetId } = person.payload;
  const takePhoto = async (file: File | undefined) => {
    if (!file) return;
    const photo = await prepareFace(file).catch(() => toast(t('photo.unreadable')));
    if (photo) await look({ patch: {}, file: photo, ...(emoji ? { unset: ['emoji'] } : {}) });
  };
  return (
    <>
      <div className="people-one">
        <button
          type="button"
          className="people-face"
          aria-label={t('people.face', { name })}
          aria-expanded={dressing}
          onClick={() => setDressing(!dressing)}
        >
          <Face {...faceOf(person)} index={index} />
        </button>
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
      {dressing && (
        <div className="people-look arrive">
          <IconChoice<string>
            aria-label={t('people.face', { name })}
            items={faces.map((value) => ({ value, emoji: value, label: value }))}
            value={emoji ?? ''}
            onValueChange={(value) =>
              void look({ patch: { emoji: value }, ...(assetId ? { unset: ['assetId'] } : {}) })
            }
          />
          <Button onClick={() => files.current?.click()}>
            <Icon name="photo" />
            {t('photo.own')}
          </Button>
          <input
            ref={files}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              void takePhoto(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
      )}
    </>
  );
}
