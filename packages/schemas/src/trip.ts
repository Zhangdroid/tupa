import { z } from 'zod';

const label = z.string().trim().min(1).max(1024);
const zone = z
  .string()
  .max(128)
  .regex(/^[A-Za-z][A-Za-z0-9_+./-]*$/)
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  });

// Travel dates are local calendar days. A trip can exist before dates are known.
export const tripDetails = z
  .object({
    destination: label.optional(),
    startDay: z.iso.date().optional(),
    endDay: z.iso.date().optional(),
    timeZone: zone.optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    budgetMinor: z.int().nonnegative().optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (t) =>
      (!t.endDay || (!!t.startDay && t.startDay <= t.endDay)) &&
      (t.budgetMinor === undefined || !!t.currency),
  );

export const itineraryDetails = z.object({
  kind: label,
  timeZone: zone,
  endTimeZone: zone.optional(),
  place: label.optional(),
  address: label.optional(),
  notes: z.string().max(8192).optional(),
});
type Fields<T> = { [K in keyof T]: Exclude<T[K], undefined> };
export type TripDetails = Fields<z.input<typeof tripDetails>>;
export type ItineraryDetails = Fields<z.input<typeof itineraryDetails>>;

const instant = z.iso
  .datetime({ offset: true })
  .refine((value) => Number.isFinite(Date.parse(value)));
export const scheduledItem = z
  .object({
    title: label,
    start: instant,
    end: instant.optional(),
    itineraryV1: itineraryDetails,
  })
  .refine(({ start, end }) => !end || Date.parse(start) <= Date.parse(end));

export function localDay(instant: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  return ['year', 'month', 'day']
    .map((key) => parts.find((part) => part.type === key)!.value)
    .join('-');
}
