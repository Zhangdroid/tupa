import { widest } from '../../core/photos';
import { useNavigate } from '@tanstack/react-router';
import {
  Button,
  DateRangeField,
  Icon,
  SelectField,
  SuggestField,
  SuggestListField,
  TextField,
  toast,
  useField,
} from '@tupa/controls';
import { Choices, FieldPair, FormSheet } from '@tupa/app-web/form';
import { homeCurrency } from '@tupa/account/preferences';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { isOwn, photoAddress, PhotoChoice, type AnyPhoto, type Cover } from '@tupa/app-web/photo';
import { useRecords } from '@tupa/app-web/records';
import { coverOf, sceneOf } from '@tupa/app-web/scene';
import { useDestinations, usePhotos, type Place } from '@tupa/app-web/world';
import { sceneNames, type SceneName } from '@tupa/scenes';
import type { TripDestination } from '@tupa/schemas/trip';
import { useCurrencies } from '@tupa/app-web/money/currencies';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFormats } from '../format';
import { useTripPhoto } from '../photo';
import { createTrip, datesNote, nextTime, removeTrip, updateTrip } from '../../core/actions';
import { onceMore } from '../../core/link';
import { namesIn, type TripView } from '../../core/model';
import { amountText, parseAmount } from '../../core/money';
import { cityOf, findZones, guessPlace, isZone, placesIn } from '../../core/places';
import type { SaidTrip } from '../../core/sentence';
import { daysBetween, deviceZone, today } from '../../core/time';
import { defaultTitle } from '../../core/title';

const idOf = ({ name, detail }: Pick<Place, 'name' | 'detail'>) => `${name}/${detail ?? ''}`;
const suggestion = (place: Pick<Place, 'name' | 'detail'>) => ({
  id: idOf(place),
  title: place.name,
  ...(place.detail ? { detail: place.detail } : {}),
});
const inWords = ({ name, detail }: TripDestination) => [name, detail].filter(Boolean).join(', ');

/**
 * A new trip needs only a place. The place suggests the name, the local time, the money and the
 * photo. The top of the form already looks like the trip, and its name is typed right there.
 */
export function TripForm({
  open,
  onClose,
  onReopen,
  trip,
  like,
  said,
}: {
  open: boolean;
  onClose: () => void;
  onReopen?: (() => void) | undefined;
  trip?: TripView;
  /** The trip that a new one repeats. */
  like?: TripView;
  /** What a sentence said about a new one. */
  said?: SaidTrip;
}) {
  const t = useTranslations();
  const region = useRegion();
  const formats = useFormats();
  const store = useRecords();
  const navigate = useNavigate();
  const from = trip ?? like;
  const before = from?.details;
  const again = like && nextTime(like.details, today(like.timeZone));

  const [places, setPlaces] = useState<TripDestination[]>(from?.destinations ?? []);
  const [query, setQuery] = useState(said?.place ?? '');
  const [noPlace, setNoPlace] = useState(false);
  // Several places in one line are not the name of one.
  const found = useDestinations(placesIn(query, region).length > 1 ? '' : query);
  const [dates, setDates] = useState({
    start: (said ?? again ?? before)?.startDay ?? '',
    end: said?.endDay ?? again?.endDay ?? before?.endDay ?? before?.startDay ?? '',
  });
  // Text that is still in the field counts, because people expect the main button to include it.
  const typed: TripDestination[] = placesIn(query, region).map((name) => ({ name }));
  const all = [...places, ...typed];
  const first = all[0];
  const sameFirst = from && first && first.name === from.destinations[0]?.name;

  const [zone, setZone] = useState<string>();
  /** What someone types to find another time zone. */
  const [zoneText, setZoneText] = useState<string>();
  const [badZone, setBadZone] = useState(false);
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
  const automatic = from && defaultTitle(from.destinations, before?.startDay, from.timeZone);
  const [title, setTitle] = useState(!from || from.title === automatic ? '' : from.title);
  const suggested = defaultTitle(all, dates.start || undefined, timeZone);

  const [people, setPeople] = useState<string[]>(
    like?.people.filter(({ id }) => id !== like.me?.id).map(({ payload }) => payload.name) ?? [],
  );
  const [person, setPerson] = useState('');
  const [more, setMore] = useState(false);

  // Undefined follows the first place.
  const kept = useTripPhoto(trip?.record);
  const [picked, setPhoto] = useState<AnyPhoto | null | undefined>(like?.record.payload.photo);
  const chosenPhoto =
    picked !== undefined ? picked : (kept ?? (trip?.record.payload.drawn ? null : undefined));
  /** Pictures of the person's own that were chosen here. */
  const [mine, setMine] = useState<{ photo: AnyPhoto; file: Blob; cover: Cover }[]>([]);
  const [chosenScene, setScene] = useState<SceneName | undefined>(
    from && sceneOf(from.record.payload.scene),
  );
  const offered = usePhotos(places[0]);
  const photo = chosenPhoto === undefined ? (widest(offered.items) ?? null) : chosenPhoto;
  const scene = chosenScene ?? guess?.scene ?? 'arch';
  const photos = useMemo(() => {
    const rest = offered.items.filter(({ id }) => id !== kept?.id);
    return [...mine.map((one) => one.photo), ...(kept ? [kept] : []), ...rest];
  }, [offered.items, mine, kept?.id, kept && isOwn(kept) && kept.url]);

  // Whoever has a keyboard types the place at once. On a phone one would come up over the form, and
  // for the name, which is the first field but needs no answer.
  const where = useRef<HTMLInputElement>(null);
  const asksPlace = !from && !said;
  useEffect(() => {
    if (!open || !asksPlace) return;
    if (matchMedia('(hover: hover) and (pointer: fine)').matches)
      where.current?.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
  }, [open, asksPlace]);

  const [failed, setFailed] = useState<string>();
  const picture =
    photo && photo.id !== failed ? photoAddress(photo, 1200, 1.7) : coverOf(scene, 'wide');

  const budget = useField(
    before?.budgetMinor && before.currency ? amountText(before.budgetMinor, before.currency) : '',
    (value) => (!value.trim() || parseAmount(value, currency) ? null : t('error.budget')),
  );
  const currencies = useCurrencies([currency, first?.currency, home]);
  // What is no zone never reaches the dates, which cannot be written without one.
  const isNamed = zoneText?.trim().toLowerCase() === cityOf(timeZone).toLowerCase();
  const noZone =
    zoneText !== undefined && !isNamed && !isZone(zoneText.trim().replaceAll(' ', '_'));
  const zoneItems = useMemo(() => findZones(zoneText ?? '', region), [zoneText, region]);

  const addPerson = () => {
    setPeople([...people, ...namesIn(person)]);
    setPerson('');
  };

  /** What new dates do to the plans, said before anyone saves them. */
  const after = { startDay: dates.start, endDay: dates.end || dates.start };
  const note = trip && datesNote(trip, after);

  const save = async () => {
    const zoneOk = !noZone && isZone(timeZone);
    setBadZone(!zoneOk);
    if (!zoneOk) setMore(true);
    setNoPlace(!first);
    if (!first || !zoneOk || !budget.check()) return false;
    const input = {
      title: title.trim() || suggested,
      scene,
      // No answer yet is not a choice of the drawing.
      photo:
        photo && isOwn(photo) ? undefined : (photo ?? (chosenPhoto === null ? null : undefined)),
      own: mine.find((one) => one.photo.id === photo?.id),
      keepOwn: !!photo && isOwn(photo) && photo.id === kept?.id,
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
    const names = [...people, ...namesIn(person)];
    if (photo && !isOwn(photo) && photo.id !== kept?.id) offered.use(photo);
    if (trip) {
      const undo = await updateTrip(store, trip, input);
      if (undo) toast(t('form.newDates'), { onUndo: () => void undo() });
      if (names.length)
        await store.write(
          trip.zoneId,
          names.map((name) => ({ kind: 'create', type: 'tupa.participant', payload: { name } })),
        );
      return true;
    }
    const { id, zoneId } = await createTrip(store, { ...input, people: [t('form.me'), ...names] });
    const copies = like && onceMore(like, input.details);
    if (copies?.length) await store.write(zoneId, copies);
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
      onReopen={onReopen}
      title={t(trip ? 'form.editTrip' : 'form.newTrip')}
      onSave={save}
      saveLabel={t(trip ? 'common.save' : 'form.create')}
      {...(trip && !trip.owner ? { onDelete: () => void remove() } : {})}
    >
      <div className="cover" data-theme="dark">
        {/* A new picture comes in over the one before. */}
        <img
          key={picture}
          src={picture}
          alt=""
          onError={() => photo && setFailed(photo.id)}
          style={photo ? { background: photo.color } : undefined}
        />
        <label>
          <span>
            <Icon name="edit" />
            {t('form.tripTitle')}
          </span>
          <textarea
            rows={1}
            placeholder={suggested || t('form.nameTrip')}
            maxLength={200}
            autoComplete="off"
            enterKeyHint="done"
            value={title}
            onChange={(event) => setTitle(event.target.value.replaceAll('\n', ' '))}
            onKeyDown={(event) => {
              // A name has one line, so the return key ends it.
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.blur();
            }}
          />
        </label>
        {dates.start && <p>{formats.range(dates.start, dates.end || dates.start)}</p>}
      </div>
      <SuggestListField
        ref={where}
        label={t('form.destination')}
        example={t('form.destinationExample')}
        icon="pin"
        maxLength={200}
        values={places.map(suggestion)}
        onValuesChange={(values) => {
          setNoPlace(false);
          setPlaces(
            values.flatMap(({ id, title }) => {
              const known =
                places.find((place) => idOf(place) === id) ??
                clean(found.items.find((place) => idOf(place) === id));
              return known ?? placesIn(title, region).map((name) => ({ name }));
            }),
          );
        }}
        query={query}
        onQueryChange={setQuery}
        items={found.items.map(suggestion)}
        busy={found.busy}
        stale={found.stale}
        removeLabel={(name) => t('form.removePlace', { name })}
        error={noPlace && !first ? t('error.destination') : null}
      />
      <DateRangeField
        startLabel={t('form.arrive')}
        endLabel={t('form.goHome')}
        value={dates}
        onValueChange={setDates}
        locale={region}
        clearLabel={t('form.noDates')}
        summary={(from, to) => t('form.nights', { count: daysBetween(from, to) })}
      />
      {note && (
        <div className="hint" role="status">
          <p>{t(note.moves ? 'form.moved' : 'form.stayed')}</p>
          {note.rebook && <p>{t('form.rebook', { titles: note.rebook })}</p>}
          {note.leftOut && <p>{t('form.leftOut', { titles: note.leftOut })}</p>}
        </div>
      )}
      {like && <p className="hint">{t('form.onceMore')}</p>}
      <PhotoChoice
        label={t('form.photo')}
        photos={photos}
        value={photo}
        onValueChange={setPhoto}
        drawing={false}
        onOwn={(own, picture, before) => {
          setMine([{ photo: own, ...picture }, ...mine.filter(({ photo }) => photo.id !== before)]);
          setPhoto(own);
        }}
      />
      <fieldset className="a-choices a-photos drawings">
        <legend>{t('form.drawing')}</legend>
        <div>
          {sceneNames.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={!photo && scene === name}
              aria-label={t('form.drawingOf', { scene: t(`scene.${name}`) })}
              onClick={() => {
                setPhoto(null);
                setScene(name);
              }}
            >
              <img src={coverOf(name, 'wide')} alt="" loading="lazy" />
              <Icon name="check" />
            </button>
          ))}
        </div>
      </fieldset>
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
      {more && (
        <div className="a-form more arrive">
          <SuggestField
            label={t('form.timeZone')}
            value={zoneText ?? (isZone(timeZone) ? cityOf(timeZone) : timeZone)}
            onValueChange={(value) => {
              setZoneText(value);
              setBadZone(false);
              const [only] = findZones(value, region, 1);
              const id = value.trim().replaceAll(' ', '_');
              if (only?.title.toLowerCase() === value.trim().toLowerCase()) setZone(only.id);
              else if (isZone(id)) setZone(id);
            }}
            onPick={({ id }) => {
              setZone(id);
              setZoneText(undefined);
            }}
            items={zoneItems}
            error={noZone && (badZone || !zoneItems.length) ? t('error.timeZone') : null}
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
