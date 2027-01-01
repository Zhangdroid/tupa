import { daysBetween } from '@tupa/app-web/time';
import { soon, type Board, type Line, type Trip } from './model';

/** What the first sentence says: how things stand today. */
export type Brief =
  | { say: 'open'; count: number; late: number }
  /** What was left has gone to tomorrow. That is fine, and nothing to celebrate. */
  | { say: 'moved' }
  | { say: 'allDone'; count: number }
  | { say: 'free' };

export function briefOf(
  { today, done }: Pick<Board, 'today' | 'done'>,
  now: { day: string; clock: string },
  moved = false,
): Brief {
  const open = today.filter((line) => !line.done);
  if (open.length)
    return { say: 'open', count: open.length, late: open.filter((one) => isLate(one, now)).length };
  if (moved) return { say: 'moved' };
  const count = done.length + today.length;
  return count ? { say: 'allDone', count } : { say: 'free' };
}

/** Since another day, or since an hour that is over. */
export const isLate = ({ done, day, time }: Line, now: { day: string; clock: string }) =>
  !done && Boolean(day && (day < now.day || (day === now.day && time && time < now.clock)));
/** What comes next at a time of today. */
export const nextOf = ({ today }: Pick<Board, 'today'>, now: { day: string; clock: string }) =>
  today.find(({ done, day, time }) => !done && day === now.day && time && time >= now.clock);

/** What became due after the last look, up to now. */
export const dueSince = (
  lines: readonly Line[],
  last: { day: string; clock: string },
  now: { day: string; clock: string },
) =>
  lines.filter(
    ({ done, day, time }) =>
      !done &&
      day === now.day &&
      time &&
      time <= now.clock &&
      (last.day < now.day || time > last.clock),
  );

/** What people forget before they leave, with the days it needs. `abroad` is only for another country. */
const usual = [
  { name: 'passport', lead: 30, abroad: true },
  { name: 'insurance', lead: 14, abroad: true },
  { name: 'adapter', lead: 3, abroad: true },
  { name: 'neighbor', lead: 3, abroad: false },
  { name: 'checkIn', lead: 1, abroad: false },
] as const;
export type Usual = (typeof usual)[number]['name'];

/** Suggestions for a trip that has hardly anything on its list, while there is still time for them. */
export function suggest(
  { lines }: Pick<Board, 'lines'>,
  trip: Trip,
  now: string,
  /** The country of the reader, such as DE. */
  home: string | undefined,
  nameOf: (name: Usual) => string,
) {
  const own = lines.filter((line) => line.trip?.id === trip.id);
  if (!trip.from || trip.from <= now || own.length >= 4) return [];
  const known = new Set(own.map(({ title }) => title));
  const left = daysBetween(now, trip.from);
  if (left > soon) return [];
  const isAbroad = !trip.countries.length || trip.countries.some((country) => country !== home);
  return usual
    .filter(({ lead, abroad }) => lead <= left && (isAbroad || !abroad))
    .map(({ name, lead }) => ({ title: nameOf(name), lead }))
    .filter(({ title }) => !known.has(title))
    .slice(0, 3);
}
