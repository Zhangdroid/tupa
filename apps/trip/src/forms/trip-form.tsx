import { useNavigate } from '@tanstack/react-router';
import { Button, Chip, TextField, toast, useField } from '@tupa/controls';
import { Choices, FieldPair, FormSheet } from '@tupa/app-web/form';
import { useLocale, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { sceneNames, type SceneName } from '@tupa/scenes';
import { useEffect, useId, useState } from 'react';
import { sceneOf, useScenePreview } from '../app/scene-layer';
import { createTrip, removeTrip, updateTrip } from '../core/actions';
import type { TripView } from '../core/model';
import { amountText, parseAmount } from '../core/money';
import { guessPlace, isCurrency, isZone, zones } from '../core/places';
import { deviceZone } from '../core/time';

/**
 * A new trip needs only a place. The place suggests the local time, the money and the picture, and
 * the picture behind the sheet changes while it is typed.
 */
export function TripForm({
  open,
  onClose,
  trip,
}: {
  open: boolean;
  onClose: () => void;
  trip?: TripView;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const store = useRecords();
  const navigate = useNavigate();
  const preview = useScenePreview();
  const zoneList = useId();
  const before = trip?.details;

  const destination = useField(before?.destination ?? '', (value) =>
    value.trim() || trip ? null : t('error.destination'),
  );
  const title = useField(trip?.title ?? '');
  const [start, setStart] = useState(before?.startDay ?? '');
  const end = useField(before?.endDay ?? '', (value) =>
    value && start && value < start ? t('error.dates') : null,
  );
  const [people, setPeople] = useState<string[]>([]);
  const [person, setPerson] = useState('');
  const [more, setMore] = useState(false);
  // Undefined follows the destination.
  const [chosenScene, setScene] = useState<SceneName | undefined>(
    trip && sceneOf(trip.record.payload.scene),
  );
  const [zone, setZone] = useState<string | undefined>(before?.timeZone);
  const [money, setMoney] = useState<string | undefined>(before?.currency);
  const guess = guessPlace(destination.value);
  const scene = chosenScene ?? guess?.scene ?? 'arch';
  const timeZone = zone ?? guess?.timeZone ?? deviceZone();
  const currency = (
    money ??
    guess?.currency ??
    (locale.startsWith('zh') ? 'CNY' : 'USD')
  ).toUpperCase();
  const budget = useField(
    before?.budgetMinor && before.currency ? amountText(before.budgetMinor, before.currency) : '',
    (value) => (!value.trim() || parseAmount(value, currency) ? null : t('error.budget')),
  );

  const touched = destination.value.trim() !== '' || chosenScene !== undefined;
  useEffect(() => {
    preview(open && touched ? scene : undefined);
    return () => preview(undefined);
  }, [preview, open, touched, scene]);

  const addPerson = () => {
    const name = person.trim();
    if (name) setPeople([...people, name]);
    setPerson('');
  };

  const save = async () => {
    const zoneOk = isZone(timeZone);
    const moneyOk = isCurrency(currency);
    if (!zoneOk || !moneyOk) setMore(true);
    if (!destination.check() || !end.check() || !zoneOk || !moneyOk || !budget.check())
      return false;
    const input = {
      title: title.value.trim() || destination.value.trim() || trip!.title,
      scene,
      details: {
        destination: destination.value.trim(),
        // An end alone says little, so it becomes a trip of one day.
        startDay: start || end.value || undefined,
        endDay: end.value || start || undefined,
        timeZone,
        currency,
        budgetMinor: parseAmount(budget.value, currency),
      },
    };
    // A name still in the field counts: people expect the main button to include it.
    const names = person.trim() ? [...people, person.trim()] : people;
    if (trip) {
      await updateTrip(store, trip, input);
      if (names.length)
        await store.write(
          trip.zoneId,
          names.map((name) => ({ kind: 'create', type: 'tupa.participant', payload: { name } })),
        );
      return true;
    }
    const { id } = await createTrip(store, { ...input, people: [t('form.me'), ...names] });
    void navigate({ to: '/$tripId', params: { tripId: id }, search: { view: 'plan' } });
    return true;
  };

  const remove = async () => {
    if (!trip) return;
    onClose();
    await navigate({ to: '/' });
    const undo = await removeTrip(store, trip.zoneId);
    toast(t('common.deleted'), { onUndo: () => void undo() });
  };

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={t(trip ? 'form.editTrip' : 'form.newTrip')}
      onSave={save}
      saveLabel={t(trip ? 'common.save' : 'form.create')}
      {...(trip ? { onDelete: () => void remove() } : {})}
    >
      <TextField
        label={t('form.destination')}
        example={t('form.destinationExample')}
        autoComplete="off"
        maxLength={200}
        {...destination.props}
      />
      <FieldPair>
        <TextField
          label={t('form.start')}
          type="date"
          value={start}
          error={null}
          onChange={(event) => {
            const next = event.target.value;
            setStart(next);
            if (next && end.value && end.value < next) end.setValue(next);
          }}
        />
        <TextField label={t('form.end')} type="date" min={start || undefined} {...end.props} />
      </FieldPair>
      {trip?.details.startDay && start !== trip.details.startDay && (
        <p className="hint">{t('form.moved')}</p>
      )}
      <Choices label={t('form.withPeople')}>
        {trip?.people.map((existing) => (
          <span key={existing.id} className="person">
            {existing.payload.name}
          </span>
        ))}
        {people.map((name, index) => (
          <button
            // Two companions can share a name.
            key={`${index}${name}`}
            type="button"
            className="person person-new"
            aria-label={t('form.remove', { name })}
            onClick={() => setPeople(people.filter((_, i) => i !== index))}
          >
            {name}
            <i aria-hidden="true">×</i>
          </button>
        ))}
        <TextField
          label={t('form.addPerson')}
          example={t('form.addPersonExample')}
          value={person}
          maxLength={80}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => setPerson(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            addPerson();
          }}
        />
      </Choices>
      {!more && (
        <p className="hint">
          {t('form.local', { zone: timeZone.split('/').at(-1)!.replaceAll('_', ' '), currency })}
        </p>
      )}
      {more && (
        <div className="a-form more arrive">
          <TextField
            label={t('form.titleOptional')}
            example={t('form.titleExample')}
            maxLength={200}
            {...title.props}
            error={undefined}
          />
          <Choices label={t('form.scene')}>
            {sceneNames.map((name) => (
              <Chip key={name} pressed={scene === name} onPressedChange={() => setScene(name)}>
                {t(`scene.${name}`)}
              </Chip>
            ))}
          </Choices>
          <TextField
            label={t('form.timeZone')}
            list={zoneList}
            value={timeZone}
            error={isZone(timeZone) ? null : t('error.timeZone')}
            onChange={(event) => setZone(event.target.value.trim())}
          />
          <datalist id={zoneList}>
            {zones().map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <FieldPair>
            <TextField
              label={t('form.currency')}
              value={currency}
              maxLength={3}
              autoCapitalize="characters"
              error={isCurrency(currency) ? null : t('error.currency')}
              onChange={(event) => setMoney(event.target.value.trim())}
            />
            <TextField label={t('form.budget')} inputMode="decimal" {...budget.props} />
          </FieldPair>
        </div>
      )}
      <Button variant="ghost" className="more-toggle" onClick={() => setMore(!more)}>
        {t(more ? 'form.less' : 'form.more')}
      </Button>
    </FormSheet>
  );
}
