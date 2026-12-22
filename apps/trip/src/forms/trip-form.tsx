import { widest } from '../core/photos';
import { useNavigate } from '@tanstack/react-router';
import {
  Button,
  Chip,
  DateRangeField,
  SelectField,
  SuggestField,
  SuggestListField,
  TextField,
  toast,
  useField,
} from '@tupa/controls';
import { Choices, FieldPair, FormSheet } from '@tupa/app-web/form';
import { homeCurrency } from '@tupa/account/preferences';
import { useLocale, useRegion, useTranslations } from '@tupa/app-web/i18n';
import { PhotoChoice, usePhotoPage } from '@tupa/app-web/photo';
import { useRecords } from '@tupa/app-web/records';
import { sceneOf, useScenePreview } from '@tupa/app-web/scene';
import { useDestinations, usePhotos, type Place } from '@tupa/app-web/world';
import { sceneNames, type SceneName } from '@tupa/scenes';
import type { TripDestination } from '@tupa/schemas/trip';
import type { WorldPhoto } from '@tupa/schemas/world';
import { useEffect, useMemo, useState } from 'react';
import { createTrip, removeTrip, updateTrip } from '../core/actions';
import type { TripView } from '../core/model';
import { amountText, parseAmount } from '../core/money';
import { guessPlace, isZone, zones } from '../core/places';
import { daysBetween, deviceZone } from '../core/time';
import { defaultTitle } from '../core/title';

const idOf = ({ name, detail }: Pick<Place, 'name' | 'detail'>) => `${name}/${detail ?? ''}`;
const suggestion = (place: Pick<Place, 'name' | 'detail'>) => ({
  id: idOf(place),
  title: place.name,
  ...(place.detail ? { detail: place.detail } : {}),
});
const inWords = ({ name, detail }: TripDestination) => [name, detail].filter(Boolean).join(', ');

/**
 * A new trip needs only a place. The place suggests the name, the local time, the money and the
 * photo, and the page behind the sheet changes with it.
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
  const region = useRegion();
  const store = useRecords();
  const navigate = useNavigate();
  const previewScene = useScenePreview();
  const before = trip?.details;

  const [places, setPlaces] = useState<TripDestination[]>(trip?.destinations ?? []);
  const [query, setQuery] = useState('');
  const [noPlace, setNoPlace] = useState(false);
  const found = useDestinations(query);
  const [dates, setDates] = useState({
    start: before?.startDay ?? '',
    end: before?.endDay ?? before?.startDay ?? '',
  });
  // Text that is still in the field counts, because people expect the main button to include it.
  const all = query.trim() ? [...places, { name: query.trim() }] : places;
  const first = all[0];
  const sameFirst = trip && first && first.name === trip.destinations[0]?.name;

  const [zone, setZone] = useState<string>();
  const [money, setMoney] = useState<string>();
  const guess = first && guessPlace(first.name);
  const timeZone =
    zone ??
    (sameFirst ? before?.timeZone : undefined) ??
    first?.timeZone ??
    guess?.timeZone ??
    before?.timeZone ??
    deviceZone();
  const home = homeCurrency();
  const currency =
    money ??
    (sameFirst ? before?.currency : undefined) ??
    first?.currency ??
    guess?.currency ??
    before?.currency ??
    home;

  // A name that nobody typed keeps following the places and the dates.
  const automatic = trip && defaultTitle(trip.destinations, before?.startDay, trip.timeZone);
  const [title, setTitle] = useState(!trip || trip.title === automatic ? '' : trip.title);
  const suggested = defaultTitle(all, dates.start || undefined, timeZone);

  const [people, setPeople] = useState<string[]>([]);
  const [person, setPerson] = useState('');
  const [more, setMore] = useState(false);

  // Undefined follows the first place.
  const [chosenPhoto, setPhoto] = useState<WorldPhoto | null | undefined>(
    trip?.record.payload.photo ?? (trip?.record.payload.drawn ? null : undefined),
  );
  const [chosenScene, setScene] = useState<SceneName | undefined>(
    trip && sceneOf(trip.record.payload.scene),
  );
  const offered = usePhotos(places[0]);
  const photo = chosenPhoto === undefined ? (widest(offered.items) ?? null) : chosenPhoto;
  const scene = chosenScene ?? guess?.scene ?? 'arch';
  const photos = useMemo(() => {
    const kept = trip?.record.payload.photo;
    const rest = offered.items.filter(({ id }) => id !== kept?.id);
    return kept ? [kept, ...rest] : rest;
  }, [offered.items, trip]);

  const touched = Boolean(first) || chosenScene !== undefined;
  usePhotoPage(open && photo ? photo : undefined);
  useEffect(() => {
    previewScene(open && touched ? scene : undefined);
    return () => previewScene(undefined);
  }, [previewScene, open, touched, scene]);

  const budget = useField(
    before?.budgetMinor && before.currency ? amountText(before.budgetMinor, before.currency) : '',
    (value) => (!value.trim() || parseAmount(value, currency) ? null : t('error.budget')),
  );
  const currencies = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'currency' });
    const near = [...new Set([currency, first?.currency, home, 'USD', 'EUR'])];
    const codes = Intl.supportedValuesOf('currency').filter((code) => !near.includes(code));
    return [...near, ...codes]
      .filter((code) => code !== undefined)
      .map((value) => ({ value, label: value, detail: names.of(value) ?? value }));
  }, [locale, currency, first?.currency, home]);
  const zoneItems = useMemo(() => {
    const words = (zone ?? '').toLowerCase().replaceAll(' ', '_');
    if (!words || isZone(words)) return [];
    return zones()
      .filter((name) => name.toLowerCase().includes(words))
      .slice(0, 6)
      .map((name) => ({ id: name, title: name.replaceAll('_', ' ') }));
  }, [zone]);

  const addPerson = () => {
    const name = person.trim();
    if (name) setPeople([...people, name]);
    setPerson('');
  };

  const save = async () => {
    const zoneOk = isZone(timeZone);
    if (!zoneOk) setMore(true);
    setNoPlace(!first);
    if (!first || !zoneOk || !budget.check()) return false;
    const input = {
      title: title.trim() || suggested,
      scene,
      // No answer yet is not a choice of the drawing.
      photo: photo ?? chosenPhoto,
      details: {
        destination: inWords(first),
        destinations: all,
        startDay: dates.start || dates.end || undefined,
        endDay: dates.end || dates.start || undefined,
        timeZone,
        currency,
        budgetMinor: parseAmount(budget.value, currency),
      },
    };
    const names = person.trim() ? [...people, person.trim()] : people;
    if (photo && photo.id !== trip?.record.payload.photo?.id) offered.use(photo);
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
    const undo = await removeTrip(store, trip);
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
      <SuggestListField
        label={t('form.destination')}
        example={t('form.destinationExample')}
        icon="pin"
        maxLength={200}
        values={places.map(suggestion)}
        onValuesChange={(values) => {
          setNoPlace(false);
          setPlaces(
            values.map(
              ({ id, title: name }) =>
                places.find((place) => idOf(place) === id) ??
                clean(found.items.find((place) => idOf(place) === id)) ?? { name },
            ),
          );
        }}
        query={query}
        onQueryChange={setQuery}
        items={found.items.map(suggestion)}
        busy={found.busy}
        removeLabel={(name) => t('form.removePlace', { name })}
        error={noPlace && !first ? t('error.destination') : null}
      />
      <TextField
        label={t('form.tripTitle')}
        example={suggested || t('form.tripTitleExample')}
        maxLength={200}
        autoComplete="off"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      {!title.trim() && suggested && (
        <p className="hint">{t('form.autoTitle', { title: suggested })}</p>
      )}
      <DateRangeField
        startLabel={t('form.start')}
        endLabel={t('form.end')}
        value={dates}
        onValueChange={setDates}
        locale={region}
        clearLabel={t('form.noDates')}
        summary={(from, to) => t('form.nights', { count: daysBetween(from, to) })}
      />
      {trip?.details.startDay && dates.start && dates.start !== trip.details.startDay && (
        <p className="hint">{t('form.moved')}</p>
      )}
      {photos.length > 0 && (
        <PhotoChoice
          label={t('form.photo')}
          photos={photos}
          value={photo}
          onValueChange={setPhoto}
        />
      )}
      {!photo && (photos.length > 0 || trip) && (
        <Choices label={t('form.scene')}>
          {sceneNames.map((name) => (
            <Chip key={name} pressed={scene === name} onPressedChange={() => setScene(name)}>
              {t(`scene.${name}`)}
            </Chip>
          ))}
        </Choices>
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
          icon="person-add"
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
      {!more && first && (
        <p className="hint">
          {t('form.local', { zone: timeZone.split('/').at(-1)!.replaceAll('_', ' '), currency })}
        </p>
      )}
      {more && (
        <div className="a-form more arrive">
          <SuggestField
            label={t('form.timeZone')}
            value={(zone ?? timeZone).replaceAll('_', ' ')}
            onValueChange={(value) => setZone(value.trim().replaceAll(' ', '_'))}
            onPick={({ id }) => setZone(id)}
            items={zoneItems}
            error={isZone(timeZone) ? null : t('error.timeZone')}
          />
          <FieldPair>
            <SelectField
              label={t('form.currency')}
              value={currency}
              onValueChange={setMoney}
              items={currencies}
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

/** Only what a trip keeps about a place, without fields that are not known. */
function clean(place: Place | undefined): TripDestination | undefined {
  if (!place) return undefined;
  const { name, detail, country, timeZone, currency, latitude, longitude } = place;
  const kept = { name, detail, country, timeZone, currency, latitude, longitude };
  return JSON.parse(JSON.stringify(kept)) as TripDestination;
}
