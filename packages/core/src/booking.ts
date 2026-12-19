// Booking confirmations (an email, a PDF, a screenshot) read by an on-device
// model. Its context is small, so the model fills a flat, short draft per
// booking; `bookingAdditions` turns the drafts into the same additions that
// assistant imports make, so the import preview and merging are shared.

import { z } from 'zod';

import { TRANSPORT_MODES, type Item } from './itinerary';
import { parseAdditions } from './validate';
import type { Additions } from './itinerary';
import type { Result } from './validate';

const BOOKING_KINDS = ['flight', 'lodging', 'transport', 'activity', 'restaurant'] as const;
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe('YYYY-MM-DD');
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .describe('HH:MM, 24-hour, local');
const words = (max: number) => z.string().trim().min(1).max(max);

export const BookingDraftSchema = z.strictObject({
  kind: z.enum(BOOKING_KINDS),
  title: words(120).describe('A few words, e.g. "Tokyo to Kyoto" or "Hotel Gracery".'),
  confirmation: words(64).optional().describe('The booking or confirmation code.'),
  provider: words(100).optional().describe('Who it is booked with.'),
  startDate: date.optional().describe('Departure, check-in or start date: YYYY-MM-DD.'),
  startTime: time.optional(),
  endDate: date.optional().describe('Arrival, check-out or end date: YYYY-MM-DD.'),
  endTime: time.optional(),
  fromCode: z
    .string()
    .regex(/^[A-Z0-9]{3,4}$/)
    .optional()
    .describe('Flights and transport: departure airport or station code.'),
  fromName: words(120).optional(),
  fromTerminal: words(20).optional().describe('Flights: departure terminal, e.g. "2".'),
  toCode: z
    .string()
    .regex(/^[A-Z0-9]{3,4}$/)
    .optional()
    .describe('Flights and transport: arrival airport or station code.'),
  toName: words(120).optional(),
  toTerminal: words(20).optional().describe('Flights: arrival terminal.'),
  carrier: words(100).optional().describe('Airline or operator.'),
  number: words(20).optional().describe('Flight or service number, e.g. "NH 106".'),
  mode: z.enum(TRANSPORT_MODES).optional().describe('Transport only.'),
  seat: words(40).optional(),
  placeName: words(200).optional().describe('Hotel, venue or restaurant name.'),
  address: words(300).optional(),
  room: words(100).optional().describe('Lodging only: the room type.'),
  partySize: z.int().min(1).max(100).optional(),
  amount: z.number().min(0).max(1e9).optional().describe('The total paid, the number only.'),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional()
    .describe('ISO 4217 code, e.g. "EUR".'),
});

export const BookingDraftsSchema = z.strictObject({
  bookings: z.array(BookingDraftSchema).max(8).describe('Every booking in the text, in order.'),
});

export type BookingDraft = z.output<typeof BookingDraftSchema>;

/** Instructions for the on-device model, which also gets the schema and the text. */
export const BOOKING_INSTRUCTIONS = `You read a booking confirmation, such as an email, a PDF or a screenshot, and list what was booked. Fill only what the text says; leave everything else out.
One booking per flight leg, stay, train or bus ride, ticket or table. A round trip is two flights.
Dates are YYYY-MM-DD and times HH:MM, 24-hour, local to where things happen. Lodging starts at check-in and ends at check-out.
Codes: IATA airport codes for flights, such as "HND". Currency: the ISO code of the total paid.
title: a few words in the text's language, such as "Tokyo to Osaka" or the hotel's name.`;

/** `BookingDraftsSchema` as JSON Schema, for models that take one. */
export function bookingJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(BookingDraftsSchema, { io: 'output' }) as Record<string, unknown>;
}

const moment = (day: string | undefined, at: string | undefined) =>
  day === undefined ? undefined : at === undefined ? day : `${day}T${at}`;

function place(name: string | undefined, code?: string, address?: string, terminal?: string) {
  if (name === undefined && code === undefined && address === undefined) return undefined;
  return {
    ...(name !== undefined && { name }),
    ...(code !== undefined && { code }),
    ...(address !== undefined && { address }),
    ...(terminal !== undefined && { terminal }),
  };
}

/** One draft as an item of the import model, booked. */
export function bookingItem(draft: BookingDraft): Item {
  const start = moment(draft.startDate, draft.startTime);
  // A trip that lands the same day may give only the arrival time.
  const end = moment(draft.endDate ?? (draft.endTime && draft.startDate), draft.endTime);
  const travel = draft.kind === 'flight' || draft.kind === 'transport';
  const flight = draft.kind === 'flight';
  const from = travel
    ? place(draft.fromName, draft.fromCode, undefined, flight ? draft.fromTerminal : undefined)
    : undefined;
  const to = travel
    ? place(draft.toName, draft.toCode, undefined, flight ? draft.toTerminal : undefined)
    : undefined;
  const where = travel ? undefined : place(draft.placeName, undefined, draft.address);
  const item = {
    kind: draft.kind,
    title: draft.title,
    status: 'booked',
    ...(start !== undefined && { start }),
    ...(end !== undefined && { end }),
    ...(draft.confirmation !== undefined && { confirmation: draft.confirmation }),
    ...(draft.provider !== undefined && { provider: draft.provider }),
    ...(draft.amount !== undefined &&
      draft.currency !== undefined && {
        price: { amount: draft.amount, currency: draft.currency },
      }),
    ...(where !== undefined && { place: where }),
    ...(from !== undefined && { from }),
    ...(to !== undefined && { to }),
    ...(travel && draft.carrier !== undefined && { carrier: draft.carrier }),
    ...(travel && draft.number !== undefined && { number: draft.number }),
    ...(travel && draft.seat !== undefined && { seat: draft.seat }),
    ...(draft.kind === 'transport' && { mode: draft.mode ?? 'other' }),
    ...(draft.kind === 'lodging' && draft.room !== undefined && { room: draft.room }),
    ...(draft.kind === 'restaurant' &&
      draft.partySize !== undefined && { partySize: draft.partySize }),
  };
  return item as Item;
}

/**
 * The drafts as additions for the import preview. Drafts that don't make a
 * valid item on their own are left out; none left is an error.
 */
export function bookingAdditions(drafts: readonly BookingDraft[]): Result<Additions> {
  const items = drafts.flatMap((draft) => {
    const one = parseAdditions({ items: [bookingItem(draft)] });
    return one.ok ? one.value.items : [];
  });
  if (items.length === 0) return parseAdditions({ items: [] });
  return parseAdditions({ items });
}
