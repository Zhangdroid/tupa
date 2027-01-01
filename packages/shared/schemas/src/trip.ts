import { z } from 'zod';
import { dateFormat } from './formats';

const label = z.string().trim().min(1).max(1024);
const zone = z
  .string()
  .max(128)
  .regex(/^[A-Za-z][A-Za-z0-9_+./-]*$/)
  .refine((timeZone) => {
    try {
      dateFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  });

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const currency = z.string().regex(/^[A-Z]{3}$/);

/** Somewhere a trip goes. Only the name is certain, because a person may have written it. */
export const tripDestination = z.object({
  name: label,
  detail: label.optional(),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  timeZone: zone.optional(),
  currency: currency.optional(),
  latitude: latitude.optional(),
  longitude: longitude.optional(),
});

// Travel dates are local calendar days. A trip can exist before dates are known.
export const tripDetails = z
  .object({
    /** The first destination in words, for readers that know only one. */
    destination: label.optional(),
    destinations: z.array(tripDestination).max(40).optional(),
    startDay: z.iso.date().optional(),
    endDay: z.iso.date().optional(),
    timeZone: zone.optional(),
    currency: currency.optional(),
    budgetMinor: z.int().nonnegative().optional(),
    /** Settle everything in this currency. Without it, each currency is settled on its own. */
    settleCurrency: currency.optional(),
    /** Rates that a person typed: how much one unit of a currency is in `settleCurrency`. */
    rates: z.record(currency, z.number().positive()).optional(),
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
  latitude: latitude.optional(),
  longitude: longitude.optional(),
  /** Nothing said means planned. */
  status: z.enum(['planned', 'booked', 'maybe']).optional(),
  confirmation: label.optional(),
  /** A booking page or ticket. */
  link: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .optional(),
  /** The number of a flight or train, and the seat on it. */
  number: label.optional(),
  seat: label.optional(),
  /** The airline or railway, whom it was booked with, and the room of a stay. */
  carrier: label.optional(),
  provider: label.optional(),
  room: label.optional(),
  price: z.object({ minor: z.int().nonnegative(), currency }).optional(),
  /** Participants who take part. Nothing said means everyone. */
  people: z.array(z.uuid()).max(100).optional(),
});
/** The own picture of a trip. The record names the file in `assetId`, so that it is kept. */
export const tripCover = z.object({
  width: z.int().positive(),
  height: z.int().positive(),
  /** Stands in while the picture loads. */
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});
export type TripCover = z.infer<typeof tripCover>;
export type TripDestination = Fields<z.input<typeof tripDestination>>;
/** What is stored: a field is there or it is not, at every level. */
type Fields<T> = T extends (infer Item)[]
  ? Fields<Item>[]
  : T extends object
    ? { [K in keyof T]: Fields<Exclude<T[K], undefined>> }
    : T;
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
  const parts = dateFormat('en', {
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
