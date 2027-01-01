import { useTranslations } from '@tupa/app-web/i18n';
import { Degrees, Living, skyOf } from '@tupa/app-web/moment';
import { useSession } from '@tupa/app-web/session';
import { useDayWeather, useWeather, type DayWeather } from '@tupa/app-web/world';
import { useMemo, useState } from 'react';
import { useNow } from '../clock';
import { useFormats } from '../format';
import { brief, citiesOf, whereabouts } from '../../core/brief';
import type { Stop, TripSummary, TripView } from '../../core/model';
import { sampleDay, sampleWeather } from '../../core/samples';
import { deviceZone, today } from '../../core/time';

/** A plan with a position in the time zone of the trip. A flight begins somewhere else. */
const landing = (trip: TripView) =>
  trip.days
    .flatMap(({ stops }) => stops.map(({ record }) => record.payload.itineraryV1))
    .find(
      ({ kind, latitude, timeZone }) =>
        latitude !== undefined &&
        kind !== 'flight' &&
        kind !== 'train' &&
        timeZone === trip.timeZone,
    );

/** Where someone is on this trip, or its first destination, which lies in the time zone of the trip. */
export function destinationNow(trip: TripSummary | TripView, now: Date) {
  const first = trip.destinations[0];
  const here = 'days' in trip ? whereabouts(trip, now) : undefined;
  if (here && here !== first) return here;
  if (!first || first.latitude !== undefined) return first;
  // Without a position of its own, the hotel or the first thing to do there says where it is.
  const near = 'days' in trip ? landing(trip) : undefined;
  return {
    ...first,
    timeZone: first.timeZone ?? trip.timeZone,
    latitude: near?.latitude,
    longitude: near?.longitude,
  };
}

/** The weather where this trip is about to be, or where the person is during it. */
export function useTripWeather(trip: TripSummary | TripView) {
  const { demo } = useSession();
  const now = useNow();
  const here = destinationNow(trip, new Date(now));
  const found = useWeather(here);
  // Samples look nothing up. Their weather is made up, like the rest of them.
  return demo ? sampleWeather(here?.country, new Date(now)) : found;
}

/** The weather of a day: the forecast, how it was, or what is usual when no forecast reaches it. */
export function useTripDayWeather(trip: TripView, day: string): DayWeather | undefined {
  const { demo } = useSession();
  const now = new Date(useNow());
  // Each day has the sky of its own city.
  const here = citiesOf(trip, day).at(-1) ?? destinationNow(trip, now);
  const days = trip.days.map((item) => item.day);
  const found = useDayWeather(here, day, days);
  return demo ? sampleDay(here?.country, day, now) : found;
}

/** Says that the weather of far days is no forecast. The last day is the one furthest away. */
export function UsualNote({ trip }: { trip: TripView }) {
  const t = useTranslations('trip');
  const last = trip.days.at(-1)?.day ?? '';
  return useTripDayWeather(trip, last)?.kind === 'usual' && <p>{t('usualNote')}</p>;
}

/** Sentences come in one after another the first time in a day. After that they are just there. */
function useFirstToday(id: string) {
  const [first] = useState(() => {
    const key = 'tupa.trip.greeted';
    const mark = `${id}/${today(deviceZone())}`;
    try {
      const seen = JSON.parse(localStorage.getItem(key) ?? '[]') as string[];
      if (seen.includes(mark)) return false;
      localStorage.setItem(key, JSON.stringify([mark, ...seen].slice(0, 20)));
    } catch {
      // Without storage every visit is a first one.
    }
    return true;
  });
  return first;
}

/** What a friend would say about the trip now. Something it names can be opened. */
export function Greeting({
  trip,
  lines: count = 3,
  onOpen,
}: {
  trip: TripView;
  lines?: number;
  onOpen?: (stop: Stop) => void;
}) {
  const t = useTranslations('brief');
  const formats = useFormats();
  const now = useNow();
  const weather = useTripWeather(trip);
  const first = useFirstToday(trip.record.id);
  const lines = useMemo(
    () => brief(trip, new Date(now), { weather, zone: deviceZone() }).slice(0, count),
    [trip, now, weather, count],
  );
  return (
    <div className="greeting" data-first={first || undefined}>
      {lines.map(({ text, values, celsius, sky, stop }, index) => (
        <p key={text} style={{ '--i': index } as React.CSSProperties}>
          {t.rich(text as 'free', {
            ...values,
            ...(values.time ? { time: formats.time(String(values.time)) } : {}),
            ...(values.day ? { day: formats.day(String(values.day)) } : {}),
            b: (chunks) => <b>{chunks}</b>,
            go: (chunks) =>
              stop && onOpen ? (
                <button type="button" onClick={() => onOpen(stop)}>
                  {chunks}
                </button>
              ) : (
                <b>{chunks}</b>
              ),
            temp: () => (celsius === undefined ? null : <Degrees celsius={celsius} />),
            sky: () => sky && <Living {...skyOf(sky.condition, sky.daylight)} />,
            wave: () => <Living emoji="👋" move="wave" />,
            plane: () => <Living emoji="✈️" move="hop" />,
            bag: () => <Living emoji="🧳" move="shake" />,
            spark: () => <Living emoji="✨" move="glint" />,
          })}
        </p>
      ))}
    </div>
  );
}
