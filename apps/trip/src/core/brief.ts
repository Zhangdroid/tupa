import type { TripDestination } from '@tupa/schemas/trip';
import type { WeatherCondition, WorldWeather } from '@tupa/schemas/world';
import { kindOf, type Stop, type TripView } from './model';
import { daysBetween, localClock, today } from './time';

/** One sentence. `text` is a message under `brief`, with what fills it. */
export interface BriefLine {
  text: string;
  values: Record<string, string | number>;
  celsius?: number;
  sky?: { condition: WeatherCondition | undefined; daylight: boolean };
  /** What the sentence talks about. It can be opened. */
  stop?: Stop;
}

/** Messages cannot have a hyphen in the name of a choice. */
const wordOf = (condition: WeatherCondition) => condition.split('-')[0]!;

const hourOf = (timeZone: string, now: Date) =>
  Number(localClock(now.toISOString(), timeZone).slice(0, 2));

function hello(hour: number) {
  if (hour < 5) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return hour < 22 ? 'evening' : 'night';
}

/** How far the clocks there are ahead of the clocks here, in minutes. */
export function clockDifference(there: string, here: string, now: Date) {
  const wall = (timeZone: string) =>
    Date.parse(`${today(timeZone, now)}T${localClock(now.toISOString(), timeZone)}:00Z`);
  return Math.round((wall(there) - wall(here)) / 60_000);
}

/** Where the person is: the only destination, or the one closest to the last plan with a place. */
export function whereabouts(trip: TripView, now: Date): TripDestination | undefined {
  const { destinations } = trip;
  if (destinations.length < 2 || trip.phase.kind !== 'now') return destinations[0];
  const last = trip.days
    .flatMap(({ stops }) => stops)
    .filter(
      ({ record: { payload } }) =>
        payload.itineraryV1.latitude !== undefined && Date.parse(payload.start) <= now.getTime(),
    )
    .at(-1)?.record.payload.itineraryV1;
  if (!last) return undefined;
  const away = (one: (typeof destinations)[number]) =>
    one.latitude === undefined
      ? Infinity
      : Math.hypot(one.latitude - last.latitude!, one.longitude! - last.longitude!);
  return destinations.reduce((a, b) => (away(b) < away(a) ? b : a));
}

/**
 * What a friend would say about this trip right now, in at most three sentences. Every one of them
 * is true at this moment. A fact that is not known, such as the weather, is left out.
 */
export function brief(
  trip: TripView,
  now: Date,
  { weather, zone }: { weather?: WorldWeather | undefined; zone: string },
): BriefLine[] {
  const { timeZone, phase } = trip;
  const place = trip.destinations[0]?.name ?? trip.title;
  const hour = hourOf(timeZone, now);
  const time = localClock(now.toISOString(), timeZone);
  const clock = (text: string, values = {}): BriefLine => ({
    text: weather ? `${text}Weather` : text,
    values: { time, ...values, ...(weather ? { condition: wordOf(weather.now.condition) } : {}) },
    ...(weather ? { celsius: weather.now.temperature } : {}),
    sky: {
      condition: weather?.now.condition,
      daylight: weather?.now.daylight ?? (hour >= 6 && hour < 19),
    },
  });

  if (phase.kind === 'undated') return [clock('timeIn', { place })];
  const stops = trip.days.flatMap((day) => day.stops);
  if (phase.kind === 'past') {
    const { startDay, endDay } = trip.details;
    const days = trip.days.filter(({ day }) => day >= startDay! && day <= (endDay ?? startDay!));
    // Weeks later nobody is just coming back.
    const isBack = !stops.length || daysBetween(endDay ?? startDay!, today(timeZone, now)) <= 14;
    return [
      ...(isBack ? [{ text: 'after', values: { place } }] : []),
      ...(stops.length
        ? [{ text: 'afterCount', values: { days: days.length, plans: stops.length } }]
        : []),
    ];
  }

  if (phase.kind === 'upcoming') {
    const { days } = phase;
    const first: BriefLine = { text: days === 1 ? 'tomorrow' : 'days', values: { place, days } };
    const flight = stops.find(
      ({ record: { payload } }) =>
        kindOf(payload.itineraryV1.kind) === 'flight' && Date.parse(payload.start) > now.getTime(),
    );
    const arrival = weather?.days.find(({ day }) => day === trip.details.startDay);
    const stay = stops.find(({ record }) => kindOf(record.payload.itineraryV1.kind) === 'stay');
    const ahead = clockDifference(timeZone, zone, now);
    const last: BriefLine | undefined =
      flight && days <= 2 && !flight.record.payload.anytime
        ? {
            text: 'flight',
            values: {
              time: localClock(
                flight.record.payload.start,
                flight.record.payload.itineraryV1.timeZone,
              ),
            },
            stop: flight,
          }
        : arrival
          ? {
              text: 'arrival',
              values: { condition: wordOf(arrival.condition) },
              celsius: arrival.high,
              sky: { condition: arrival.condition, daylight: true },
            }
          : ahead
            ? {
                text: ahead > 0 ? 'ahead' : 'behind',
                values: { hours: Math.round((Math.abs(ahead) / 60) * 10) / 10 },
              }
            : stay
              ? {
                  text: 'stay',
                  values: { title: stay.record.payload.title },
                  stop: stay,
                }
              : undefined;
    return [first, clock('timeThere'), ...(last ? [last] : [])];
  }

  const here = whereabouts(trip, now)?.name ?? (trip.destinations.length ? undefined : trip.title);
  const greeting: BriefLine = {
    text: `hello.${here ? hello(hour) : 'plain'}`,
    values: here ? { place: here } : {},
  };
  const { next } = trip;
  if (!next)
    return [greeting, clock('timeNow'), ...(stops.length ? [{ text: 'free', values: {} }] : [])];
  const { title, start } = next.record.payload;
  const day = today(timeZone, now);
  // Today stands right below and opens it into a card, so it is not said twice.
  if (next.day === day) return [greeting, clock('timeNow')];
  const values = {
    title,
    time: localClock(start, next.record.payload.itineraryV1.timeZone),
    day: next.day,
  };
  const text =
    Date.parse(start) <= now.getTime()
      ? 'nextNow'
      : Date.parse(next.day) - Date.parse(day) === 86_400_000
        ? 'nextTomorrow'
        : 'nextLater';
  return [greeting, clock('timeNow'), { text, values, stop: next }];
}
