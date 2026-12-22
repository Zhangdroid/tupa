import {
  Button,
  Chip,
  IconChoice,
  SelectField,
  SuggestField,
  TextArea,
  TextField,
  TimeField,
  toast,
  useField,
} from '@tupa/controls';
import { homeCurrency } from '@tupa/account/preferences';
import { Choices, FieldPair, FormSheet } from '@tupa/app-web/form';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { usePlaces } from '@tupa/app-web/world';
import type { ItineraryDetails } from '@tupa/schemas/trip';
import { useState } from 'react';
import { useCurrencies } from '../app/currencies';
import { useFormats } from '../app/format';
import { kindIcons } from '../app/kinds';
import { saveStop } from '../core/actions';
import { amountText, parseAmount } from '../core/money';
import { FlightLookup } from './flight-lookup';
import { useFlights } from '@tupa/app-web/world';
import type { WorldFlight } from '@tupa/schemas/world';
import { showPlan } from '../plan/day-rail';
import type { StopDraft } from '../core/sentence';
import { kindOf, stopKinds, type IdeaRecord, type StopRecord, type TripView } from '../core/model';
import { addDays, daysBetween, localClock } from '../core/time';

const statuses = ['planned', 'booked', 'maybe'] as const;
type Spot = Pick<ItineraryDetails, 'place' | 'address' | 'latitude' | 'longitude'>;

/** One form for plans and ideas. An idea is a plan whose day is still open. */
export function StopForm({
  open,
  onClose,
  trip,
  day: suggested,
  time: free = '',
  stop,
  idea,
  draft,
}: {
  open: boolean;
  onClose: () => void;
  trip: TripView;
  day?: string | undefined;
  /** When a free stretch of that day begins. */
  time?: string;
  stop?: StopRecord;
  idea?: IdeaRecord;
  /** What was understood from a sentence. */
  draft?: StopDraft;
}) {
  const t = useTranslations();
  const region = useRegion();
  const formats = useFormats();
  const store = useRecords();
  const before = stop?.payload;
  const known = before?.itineraryV1;
  const placed =
    stop && trip.days.flatMap(({ stops }) => stops).find((s) => s.record.id === stop.id);

  const what = useField(before?.title ?? idea?.payload.name ?? draft?.title ?? '', (value) =>
    value.trim() ? null : t('error.what'),
  );
  const [kind, setKind] = useState(kindOf(known?.kind ?? idea?.payload.kind ?? draft?.kind));
  const [day, setDay] = useState(placed?.day ?? suggested ?? '');
  const [time, setTime] = useState(
    stop && !before?.anytime ? clockOf(stop, 'start') : (draft?.time ?? free),
  );
  const [endTime, setEndTime] = useState(
    stop?.payload.end ? clockOf(stop, 'end') : (draft?.endTime ?? ''),
  );
  const [nights, setNights] = useState(
    placed?.endDay ? Math.max(1, daysBetween(placed.day, placed.endDay)) : (draft?.nights ?? 1),
  );
  // Typing another place forgets where the last one was.
  const [spot, setSpot] = useState<Spot>({
    place: known?.place ?? draft?.place ?? '',
    ...(known?.address && { address: known.address }),
    ...(known?.latitude !== undefined && { latitude: known.latitude }),
    ...(known?.longitude !== undefined && { longitude: known.longitude }),
  });
  const [looking, setLooking] = useState(false);
  const near = trip.destinations[0];
  const found = usePlaces(looking ? (spot.place ?? '') : '', near);
  const [notes, setNotes] = useState(known?.notes ?? idea?.payload.notes ?? '');

  const [status, setStatus] = useState(known?.status ?? draft?.status ?? 'planned');
  const [confirmation, setConfirmation] = useState(known?.confirmation ?? '');
  const link = useField(known?.link ?? '', (value) =>
    !value.trim() || URL.canParse(webAddress(value)) ? null : t('error.link'),
  );
  const [number, setNumber] = useState(known?.number ?? draft?.number ?? '');
  const [carrier, setCarrier] = useState(known?.carrier ?? '');
  const [provider, setProvider] = useState(known?.provider ?? '');
  const [room, setRoom] = useState(known?.room ?? '');
  const [currency, setCurrency] = useState(
    known?.price?.currency ?? draft?.price?.currency ?? trip.details.currency ?? homeCurrency(),
  );
  const paid = known?.price ?? draft?.price;
  const price = useField(paid ? amountText(paid.minor, paid.currency) : '', (value) =>
    !value.trim() || parseAmount(value, currency) ? null : t('error.amount', { example: '1280' }),
  );
  const currencies = useCurrencies([currency, trip.details.currency, homeCurrency()]);
  /** What the airports say about themselves. It is kept until the flight is another one. */
  const [flown, setFlown] = useState<{ timeZone?: string; endTimeZone?: string; nights: number }>();
  const findFlights = useFlights();
  const fly = (flight: WorldFlight) => {
    const { from, to, airline } = flight;
    const places = [from, to].map(({ city, airport }) => city ?? airport);
    if (!what.value.trim()) what.setValue(places.join(' → '));
    setDay(from.day);
    setTime(from.time);
    setEndTime(to.time);
    setFlown({
      timeZone: from.timeZone,
      endTimeZone: to.timeZone,
      nights: daysBetween(from.day, to.day),
    });
    if (airline) setCarrier(airline);
    setLooking(false);
    setSpot({
      place: from.airport,
      ...(from.terminal && { address: t('form.terminal', { name: from.terminal }) }),
      ...(from.latitude !== undefined && { latitude: from.latitude }),
      ...(from.longitude !== undefined && { longitude: from.longitude }),
    });
  };
  const [seat, setSeat] = useState(known?.seat ?? '');
  const everyone = trip.people.map((person) => person.id);
  const [people, setPeople] = useState<string[]>(known?.people ?? draft?.people ?? everyone);
  const [more, setMore] = useState(
    [
      known?.confirmation,
      known?.link,
      known?.people,
      known?.status,
      known?.carrier,
      known?.provider,
      known?.room,
      paid,
      draft?.people,
      draft?.status,
    ].some(Boolean),
  );

  const days = trip.days.map((item) => item.day);
  const label = (value: string) => ({
    value,
    label: formats.day(value),
    detail: formats.weekday(value),
  });
  const stay = kind === 'stay';
  const journey = kind === 'flight' || kind === 'train';
  /** It ends on another clock, so the difference between the two times says nothing. */
  const zones = flown ?? known;
  const elsewhere = journey && !!zones?.endTimeZone && zones.endTimeZone !== zones.timeZone;
  const lastDay = days.at(-1);
  const leaving = day
    ? [
        ...new Set([
          ...(lastDay && lastDay > day ? days.filter((d) => d > day) : []),
          addDays(day, nights),
        ]),
      ].sort()
    : [];

  const save = async () => {
    // Both are checked, so that both say what is wrong.
    if ([link.check(), price.check()].includes(false)) {
      setMore(true);
      return false;
    }
    const minor = parseAmount(price.value, currency);
    if (!what.check()) return false;
    // A plan that lasts longer than a day keeps its length. A shorter one ends on the next time the
    // clock shows its end, which `saveStop` works out.
    const span = placed?.endDay ? daysBetween(placed.day, placed.endDay) : 0;
    // A flight may land on the day before, on the other side of the Pacific.
    const flight = kind === 'flight' ? flown : undefined;
    const over = flight?.nights ?? (stay ? nights : span > 1 || span < 0 ? span : undefined);
    const added = await saveStop(
      store,
      trip,
      {
        title: what.value,
        kind,
        day: day || undefined,
        time: time || (stay && day ? '15:00' : undefined),
        endTime: endTime || (stay && day ? '11:00' : undefined),
        endDay: day && over !== undefined ? addDays(day, over) : undefined,
        place: spot.place,
        notes,
        details: {
          address: spot.address,
          latitude: spot.latitude,
          longitude: spot.longitude,
          ...(flight && { timeZone: flight.timeZone, endTimeZone: flight.endTimeZone }),
          status: status === 'planned' ? undefined : status,
          confirmation: confirmation.trim(),
          link: link.value.trim() ? webAddress(link.value) : undefined,
          number: journey ? number.trim() : undefined,
          seat: journey ? seat.trim() : undefined,
          carrier: journey ? carrier.trim() : undefined,
          provider: provider.trim(),
          room: stay ? room.trim() : undefined,
          price: minor ? { minor, currency } : undefined,
          people: people.length && people.length < everyone.length ? people : undefined,
        },
      },
      { ...(stop ? { stop } : {}), ...(idea ? { idea } : {}) },
    );
    if (added) showPlan(added);
    return true;
  };
  const existing = stop ?? idea;
  const remove = async (id: string) => {
    onClose();
    await store.write(trip.zoneId, [{ kind: 'remove', id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id }]),
    });
  };
  const heading = existing
    ? stop || suggested
      ? 'form.editStop'
      : 'form.editIdea'
    : suggested
      ? 'form.newStop'
      : 'form.newIdea';

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={t(heading)}
      locked={trip.readOnly ? t('trip.lookOnly') : undefined}
      onSave={save}
      {...(existing ? { onDelete: () => void remove(existing.id) } : {})}
    >
      <TextField
        label={t('form.what')}
        example={t(`example.${kind}`)}
        autoComplete="off"
        maxLength={300}
        {...what.props}
      />
      <IconChoice
        aria-label={t('form.kind')}
        value={kind}
        onValueChange={setKind}
        items={stopKinds.map((value) => ({
          value,
          label: t(`kind.${value}`),
          icon: kindIcons[value],
        }))}
      />
      {journey && (
        <FieldPair>
          <TextField
            label={t('form.number')}
            example={t('form.numberExample')}
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={40}
            value={number}
            onChange={(event) => {
              setNumber(event.target.value);
              setFlown(undefined);
            }}
          />
          <TextField
            label={t('form.seat')}
            autoComplete="off"
            maxLength={40}
            value={seat}
            onChange={(event) => setSeat(event.target.value)}
          />
        </FieldPair>
      )}
      {days.length > 0 && (
        <SelectField
          label={t('form.when')}
          value={day}
          onValueChange={setDay}
          items={[{ value: '', label: t('form.someday') }, ...days.map(label)]}
        />
      )}
      {kind === 'flight' && day && number.trim() && !trip.readOnly && findFlights && (
        <FlightLookup
          key={`${number}/${day}`}
          number={number}
          day={day}
          find={findFlights}
          onPick={fly}
        />
      )}
      {day && stay && (
        <SelectField
          label={t('form.leave')}
          value={addDays(day, nights)}
          onValueChange={(value) => setNights(daysBetween(day, value))}
          items={leaving.map(label)}
        />
      )}
      {day && (
        <FieldPair>
          <TimeField
            label={t('form.time')}
            value={time}
            onValueChange={setTime}
            locale={region}
            clearLabel={t('trip.anytime')}
          />
          <TimeField
            label={t('form.endTime')}
            value={endTime}
            onValueChange={setEndTime}
            locale={region}
            from={stay || elsewhere ? undefined : time || undefined}
            clearLabel={t('form.noEnd')}
          />
        </FieldPair>
      )}
      <SuggestField
        label={t('form.place')}
        icon="pin"
        maxLength={300}
        value={spot.place ?? ''}
        onValueChange={(place) => {
          setLooking(true);
          setSpot({ place });
        }}
        onPick={({ id }) => {
          const place = found.items.find((item, index) => `${index}${item.name}` === id);
          if (!place) return;
          setLooking(false);
          setSpot({
            place: place.name,
            ...(place.detail && { address: place.detail }),
            ...(place.latitude !== undefined && { latitude: place.latitude }),
            ...(place.longitude !== undefined && { longitude: place.longitude }),
          });
          if (!what.value.trim()) what.setValue(place.name);
        }}
        items={found.items.map((place, index) => ({
          id: `${index}${place.name}`,
          title: place.name,
          ...(place.detail && { detail: place.detail }),
        }))}
        busy={found.busy}
      />
      {spot.address && <p className="hint">{spot.address}</p>}
      <TextArea
        label={t('form.notes')}
        value={notes}
        rows={2}
        maxLength={4000}
        onChange={(event) => setNotes(event.target.value)}
      />
      {day && more && (
        <div className="a-form more arrive">
          <Choices label={t('form.status')}>
            {statuses.map((name) => (
              <Chip key={name} pressed={status === name} onPressedChange={() => setStatus(name)}>
                {t(`status.${name}`)}
              </Chip>
            ))}
          </Choices>
          {trip.people.length > 1 && (
            <Choices label={t('form.who')}>
              {trip.people.map((person) => (
                <Chip
                  key={person.id}
                  pressed={people.includes(person.id)}
                  onPressedChange={(on) =>
                    setPeople(on ? [...people, person.id] : people.filter((id) => id !== person.id))
                  }
                >
                  {person.payload.name}
                </Chip>
              ))}
            </Choices>
          )}
          <div className="amount">
            <TextField
              label={t('form.price')}
              inputMode="decimal"
              autoComplete="off"
              {...price.props}
            />
            <SelectField
              label={t('form.money')}
              value={currency}
              onValueChange={setCurrency}
              items={currencies}
            />
          </div>
          {journey && (
            <TextField
              label={t('form.carrier')}
              example={t('form.carrierExample')}
              autoComplete="off"
              maxLength={120}
              value={carrier}
              onChange={(event) => setCarrier(event.target.value)}
            />
          )}
          {stay && (
            <TextField
              label={t('form.room')}
              autoComplete="off"
              maxLength={120}
              value={room}
              onChange={(event) => setRoom(event.target.value)}
            />
          )}
          <TextField
            label={t('form.provider')}
            example={t('form.providerExample')}
            autoComplete="off"
            maxLength={120}
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
          />
          <TextField
            label={t('form.confirmation')}
            icon="ticket"
            autoComplete="off"
            maxLength={120}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
          <TextField
            label={t('form.link')}
            inputMode="url"
            autoComplete="off"
            maxLength={2000}
            {...link.props}
          />
        </div>
      )}
      {day && !more && (
        <Button variant="ghost" className="more-toggle" onClick={() => setMore(true)}>
          {t('form.details')}
        </Button>
      )}
    </FormSheet>
  );
}

/** The wall clock where the plan starts or ends, as a field keeps it. */
function clockOf({ payload: { itineraryV1, ...times } }: StopRecord, which: 'start' | 'end') {
  const zone = (which === 'end' && itineraryV1.endTimeZone) || itineraryV1.timeZone;
  return localClock(times[which]!, zone);
}

/** People leave out the first part of an address. */
const webAddress = (text: string) =>
  /^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`;
