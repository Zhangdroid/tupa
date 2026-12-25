import {
  Button,
  Chip,
  SelectField,
  SuggestField,
  TextArea,
  TextField,
  TimeField,
} from '@tupa/controls';
import { homeCurrency } from '@tupa/account/preferences';
import { Choices, FieldPair } from '@tupa/app-web/form';
import { useRegion, useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { type Place, useFlights, usePlaces } from '@tupa/app-web/world';
import type { ItineraryDetails } from '@tupa/schemas/trip';
import type { WorldFlight } from '@tupa/schemas/world';
import { type ReactNode, useRef, useState } from 'react';
import { useCurrencies } from '../app/currencies';
import { useFormats } from '../app/format';
import { saveStop } from '../core/actions';
import {
  plannedOf,
  kindOf,
  usualNights,
  type IdeaRecord,
  type StopKind,
  type StopRecord,
  type TripView,
  otherStay,
} from '../core/model';
import { amountText, parseAmount } from '../core/money';
import { addDays, daysBetween, localClock, movedEnd } from '../core/time';
import { useChecked } from './checked';
import { FlightLookup } from './flight-lookup';
import { useLayers } from './layers';

const statuses = ['planned', 'booked', 'maybe'] as const;

export interface StopValues {
  kind: StopKind;
  /** Empty while it is not decided. */
  day: string;
  time: string;
  endTime: string;
  /** Unknown until someone says it, see `usualNights`. */
  nights: number | undefined;
  spot: Pick<ItineraryDetails, 'place' | 'address' | 'latitude' | 'longitude'>;
  notes: string;
  status: (typeof statuses)[number];
  confirmation: string;
  link: string;
  number: string;
  carrier: string;
  provider: string;
  room: string;
  seat: string;
  price: string;
  currency: string;
  people: string[];
  /** What the airports say about themselves. It is kept until the flight is another one. */
  flown: { timeZone?: string; endTimeZone?: string; nights: number } | undefined;
}

/** Everything about a plan or an idea except its name. An idea is a plan whose day is still open. */
export function useStop({
  trip,
  day: suggested = '',
  time: free = '',
  stop,
  idea,
  kind: chosen,
  read,
  onName,
}: {
  trip: TripView;
  day?: string | undefined;
  /** When a free stretch of that day begins. */
  time?: string | undefined;
  stop?: StopRecord | undefined;
  idea?: IdeaRecord | undefined;
  /** Wins over the kind in the values, for a form that chooses among more kinds. */
  kind?: StopKind | undefined;
  /** What a sentence says now. */
  read?: Partial<StopValues> | undefined;
  /** A place or a flight can name a plan that has no name yet. */
  onName: (name: string) => void;
}) {
  const t = useTranslations();
  const store = useRecords();
  const before = stop?.payload;
  const waiting = idea && plannedOf(idea);
  const known = before?.itineraryV1 ?? waiting;
  const placed =
    stop && trip.days.flatMap(({ stops }) => stops).find((s) => s.record.id === stop.id);
  const everyone = trip.people.map((person) => person.id);

  const layers = useLayers<StopValues>(
    () => ({
      kind: kindOf(known?.kind ?? idea?.payload.kind),
      day: placed?.day ?? suggested,
      time: stop && !before?.anytime ? clockOf(stop, 'start') : (waiting?.time ?? free),
      endTime: stop?.payload.end ? clockOf(stop, 'end') : (waiting?.endTime ?? ''),
      nights: placed?.endDay ? Math.max(1, daysBetween(placed.day, placed.endDay)) : placed && 1,
      spot: {
        place: known?.place ?? '',
        ...(known?.address && { address: known.address }),
        ...(known?.latitude !== undefined && { latitude: known.latitude }),
        ...(known?.longitude !== undefined && { longitude: known.longitude }),
      },
      notes: known?.notes ?? idea?.payload.notes ?? '',
      status: known?.status ?? 'planned',
      confirmation: known?.confirmation ?? '',
      link: known?.link ?? '',
      number: known?.number ?? '',
      carrier: known?.carrier ?? '',
      provider: known?.provider ?? '',
      room: known?.room ?? '',
      seat: known?.seat ?? '',
      price: known?.price ? amountText(known.price.minor, known.price.currency) : '',
      currency: known?.price?.currency ?? trip.details.currency ?? homeCurrency(),
      people: known?.people ?? everyone,
      flown: undefined,
    }),
    read,
  );
  const values = chosen ? { ...layers.values, kind: chosen } : layers.values;
  const { kind, day, time, endTime, spot, flown, currency, people } = values;
  const nights = values.nights ?? (day ? usualNights(trip, day) : 1);
  const link = useChecked<HTMLInputElement>(values.link, (value) =>
    !value.trim() || URL.canParse(webAddress(value)) ? null : t('error.link'),
  );
  const price = useChecked<HTMLInputElement>(values.price, (value) =>
    !value.trim() || parseAmount(value, currency) ? null : t('error.amount', { example: '1280' }),
  );

  // Once open they stay open, also when the last of them is emptied.
  const filled =
    [
      values.confirmation,
      values.link,
      values.carrier,
      values.provider,
      values.room,
      values.price,
      known?.people,
    ].some(Boolean) ||
    values.status !== 'planned' ||
    people.length < everyone.length;
  const [more, setMore] = useState(filled);
  if (filled && !more) setMore(true);

  /** The times that hold words which are no time. */
  const bad = useRef({ start: false, end: false });

  const save = async (title: string) => {
    if (bad.current.start || bad.current.end) return false;
    // Both are checked, so that both say what is wrong.
    if ([link.check(), price.check()].includes(false)) {
      setMore(true);
      return false;
    }
    const stay = kind === 'stay';
    const journey = isJourney(kind);
    const minor = parseAmount(values.price, currency);
    // A plan that lasts longer than a day keeps its length. A shorter one ends on the next time the
    // clock shows its end, which `saveStop` works out.
    const span = placed?.endDay ? daysBetween(placed.day, placed.endDay) : 0;
    // A flight may land on the day before, on the other side of the Pacific.
    const flight = kind === 'flight' ? flown : undefined;
    const over = flight?.nights ?? (stay ? nights : span > 1 || span < 0 ? span : undefined);
    const {
      plan,
      idea: opened,
      undo,
    } = await saveStop(
      store,
      trip,
      {
        title,
        kind,
        day: day || undefined,
        time: time || (stay && day ? '15:00' : undefined),
        endTime: endTime || (stay && day ? '11:00' : undefined),
        endDay: day && over !== undefined ? addDays(day, over) : undefined,
        place: spot.place,
        notes: values.notes,
        details: {
          address: spot.address,
          latitude: spot.latitude,
          longitude: spot.longitude,
          ...(flight && { timeZone: flight.timeZone, endTimeZone: flight.endTimeZone }),
          status: values.status === 'planned' ? undefined : values.status,
          confirmation: values.confirmation.trim(),
          link: values.link.trim() ? webAddress(values.link) : undefined,
          number: journey ? values.number.trim() : undefined,
          seat: journey ? values.seat.trim() : undefined,
          carrier: journey ? values.carrier.trim() : undefined,
          provider: values.provider.trim(),
          room: stay ? values.room.trim() : undefined,
          price: minor ? { minor, currency } : undefined,
          people: people.length && people.length < everyone.length ? people : undefined,
        },
      },
      { ...(stop ? { stop } : {}), ...(idea ? { idea } : {}) },
    );
    return { added: plan, opened, undo };
  };

  return {
    ...layers,
    values: { ...values, nights },
    trip,
    known,
    own: stop?.id,
    link,
    price,
    bad,
    filled,
    more,
    setMore,
    save,
    onName,
  };
}

/** The fields below the name and the kind. */
export function StopFields({ form }: { form: ReturnType<typeof useStop> }) {
  const t = useTranslations();
  const region = useRegion();
  const formats = useFormats();
  const { values, set, isRead, trip, known, link, price, bad, more, setMore, onName } = form;
  const { kind, day, time, endTime, nights, spot, notes, status, confirmation } = values;
  const { number, carrier, provider, room, seat, currency, people, flown } = values;
  // Without a day it only shows what is known, so that nothing is kept without a word.
  const { filled } = form;
  const currencies = useCurrencies([currency, trip.details.currency, homeCurrency()]);
  const findFlights = useFlights();
  const [looking, setLooking] = useState(false);
  const wanted = looking || isRead('spot') ? (spot.place ?? '') : '';
  const found = usePlaces(wanted, trip.destinations[0]);
  const pick = (place: Place) => {
    setLooking(false);
    set({
      spot: {
        place: place.name,
        ...(place.detail && { address: place.detail }),
        ...(place.latitude !== undefined && { latitude: place.latitude }),
        ...(place.longitude !== undefined && { longitude: place.longitude }),
      },
    });
    onName(place.name);
  };
  const fly = ({ from, to, airline }: WorldFlight) => {
    onName([from, to].map(({ city, airport }) => city ?? airport).join(' → '));
    setLooking(false);
    set({
      day: from.day,
      time: from.time,
      endTime: to.time,
      flown: {
        timeZone: from.timeZone,
        endTimeZone: to.timeZone,
        nights: daysBetween(from.day, to.day),
      },
      ...(airline && { carrier: airline }),
      spot: {
        place: from.airport,
        ...(from.terminal && { address: t('form.terminal', { name: from.terminal }) }),
        ...(from.latitude !== undefined && { latitude: from.latitude }),
        ...(from.longitude !== undefined && { longitude: from.longitude }),
      },
    });
  };

  const days = trip.days.map((item) => item.day);
  // A sentence may name a day around the trip.
  const choices = [...new Set([...days, ...(day ? [day] : [])])].sort();
  const label = (value: string) => ({
    value,
    label: formats.day(value),
    detail: formats.weekday(value),
  });
  const stay = kind === 'stay';
  const taken =
    stay && day && status !== 'maybe' ? otherStay(trip, day, nights, form.own) : undefined;
  const journey = isJourney(kind);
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

  return (
    <>
      {journey && (
        <FieldPair>
          <Took on={isRead('number')}>
            <TextField
              label={t('form.number')}
              example={t('form.numberExample')}
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={40}
              value={number}
              onChange={(event) => set({ number: event.target.value, flown: undefined })}
            />
          </Took>
          <TextField
            label={t('form.seat')}
            autoComplete="off"
            maxLength={40}
            value={seat}
            onChange={(event) => set({ seat: event.target.value })}
          />
        </FieldPair>
      )}
      {choices.length > 0 && (
        <Took on={isRead('day')}>
          <SelectField
            label={t('form.when')}
            value={day}
            onValueChange={(day) => set({ day })}
            items={[{ value: '', label: t('form.someday') }, ...choices.map(label)]}
          />
        </Took>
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
        <Took on={isRead('nights')}>
          <SelectField
            label={t('form.leave')}
            value={addDays(day, nights)}
            onValueChange={(value) => set({ nights: daysBetween(day, value) })}
            items={leaving.map(label)}
          />
        </Took>
      )}
      {taken && (
        <p className="a-form-note" role="status">
          {t('form.sameNights', { title: taken.record.payload.title })}
        </p>
      )}
      {(day || time) && (
        <FieldPair>
          <Took on={isRead('time')}>
            <TimeField
              label={t('form.time')}
              value={time}
              onValueChange={(next) =>
                set({
                  time: next,
                  // Dinner an hour later also ends an hour later. A stay and a flight have two clocks.
                  ...(!stay && !flown && { endTime: movedEnd(time, endTime, next) }),
                })
              }
              locale={region}
              clearLabel={t('trip.anytime')}
              unreadable={t('error.time')}
              onUnreadable={(isSo) => (bad.current.start = isSo)}
            />
          </Took>
          <Took on={isRead('endTime')}>
            <TimeField
              label={t('form.endTime')}
              value={endTime}
              onValueChange={(endTime) => set({ endTime })}
              locale={region}
              from={stay || elsewhere ? undefined : time || undefined}
              clearLabel={t('form.noEnd')}
              unreadable={t('error.time')}
              onUnreadable={(isSo) => (bad.current.end = isSo)}
            />
          </Took>
        </FieldPair>
      )}
      <Took on={isRead('spot')}>
        <SuggestField
          label={t('form.place')}
          icon="pin"
          maxLength={300}
          value={spot.place ?? ''}
          onValueChange={(place) => {
            setLooking(true);
            set({ spot: { place } });
          }}
          onPick={({ id }) => {
            const place = found.items.find((item, index) => `${index}${item.name}` === id);
            if (place) pick(place);
          }}
          items={found.items.map((place, index) => ({
            id: `${index}${place.name}`,
            title: place.name,
            ...(place.detail && { detail: place.detail }),
          }))}
          busy={found.busy}
        />
      </Took>
      {spot.address && <p className="hint">{spot.address}</p>}
      {isRead('spot') && found.items.length > 0 && (
        <Choices label={t('add.whichPlace')}>
          {found.items.slice(0, 3).map((place) => (
            <Chip
              key={`${place.name}${place.detail}`}
              icon="pin"
              pressed={false}
              onPressedChange={() => pick(place)}
            >
              {[place.name, place.detail].filter(Boolean).join(', ')}
            </Chip>
          ))}
        </Choices>
      )}
      <TextArea
        label={t('form.notes')}
        value={notes}
        rows={2}
        maxLength={4000}
        onChange={(event) => set({ notes: event.target.value })}
      />
      {(day ? more : filled) && (
        <div className="a-form more arrive">
          <Choices label={t('form.status')}>
            {statuses.map((name) => (
              <Chip
                key={name}
                pressed={status === name}
                onPressedChange={() => set({ status: name })}
              >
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
                    set({
                      people: on ? [...people, person.id] : people.filter((id) => id !== person.id),
                    })
                  }
                >
                  {person.payload.name}
                </Chip>
              ))}
            </Choices>
          )}
          <div className="amount">
            <Took on={isRead('price')}>
              <TextField
                label={t('form.price')}
                inputMode="decimal"
                autoComplete="off"
                {...price.props}
                onChange={(event) => set({ price: event.target.value })}
              />
            </Took>
            <SelectField
              label={t('form.money')}
              value={currency}
              onValueChange={(currency) => set({ currency })}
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
              onChange={(event) => set({ carrier: event.target.value })}
            />
          )}
          {stay && (
            <TextField
              label={t('form.room')}
              autoComplete="off"
              maxLength={120}
              value={room}
              onChange={(event) => set({ room: event.target.value })}
            />
          )}
          <TextField
            label={t('form.provider')}
            example={t('form.providerExample')}
            autoComplete="off"
            maxLength={120}
            value={provider}
            onChange={(event) => set({ provider: event.target.value })}
          />
          <TextField
            label={t('form.confirmation')}
            icon="ticket"
            autoComplete="off"
            maxLength={120}
            value={confirmation}
            onChange={(event) => set({ confirmation: event.target.value })}
          />
          <TextField
            label={t('form.link')}
            inputMode="url"
            autoComplete="off"
            maxLength={2000}
            {...link.props}
            onChange={(event) => set({ link: event.target.value })}
          />
        </div>
      )}
      {day && !more && (
        <Button variant="ghost" className="more-toggle" onClick={() => setMore(true)}>
          {t('form.details')}
        </Button>
      )}
    </>
  );
}

const isJourney = (kind: StopKind) => kind === 'flight' || kind === 'train';

/** The wall clock where the plan starts or ends, as a field keeps it. */
function clockOf({ payload: { itineraryV1, ...times } }: StopRecord, which: 'start' | 'end') {
  const zone = (which === 'end' && itineraryV1.endTimeZone) || itineraryV1.timeZone;
  return localClock(times[which]!, zone);
}

/** People leave out the first part of an address. */
const webAddress = (text: string) =>
  /^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`;

/** A field lights up for a moment when a sentence fills it in. */
export const Took = ({ on, children }: { on: boolean; children: ReactNode }) => (
  <div className="took" data-on={on || undefined}>
    {children}
  </div>
);
