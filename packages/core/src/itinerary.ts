// The itinerary shape an assistant sends to Tupa and Tupa reads back from an
// import link. It is a plain document, not a stored record: the app turns it
// into records (ids, zones, clocks) when the user confirms an import.
//
// The schemas double as the tools' JSON Schema, so every field carries a
// description written for a language model.

import { z } from 'zod';

import { isLocalDate, isTimeZone, normalizeMoment } from './time';

export const LIMITS = {
  tripDays: 90,
  itemsPerDay: 60,
  items: 600,
  ideas: 200,
  additions: 100,
  expenses: 200,
  lineItems: 200,
  travelers: 50,
} as const;

export const text = (max: number) => z.string().trim().min(1).max(max);

// The pattern reaches the JSON Schema; the refinement rejects dates such as Feb 30.
export const localDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a calendar date as YYYY-MM-DD.')
  .refine(isLocalDate, 'Expected a calendar date as YYYY-MM-DD.')
  .describe('A calendar date, YYYY-MM-DD.');

const moment = z
  .string()
  .trim()
  .max(32)
  .refine(
    (value) => normalizeMoment(value, '2000-01-01') !== undefined,
    'Expected local time as YYYY-MM-DD, YYYY-MM-DDTHH:MM or HH:MM, without a UTC offset.',
  );

export const timeZone = z
  .string()
  .trim()
  .max(64)
  .refine(isTimeZone, 'Expected an IANA time zone such as "Asia/Tokyo".')
  .describe('IANA time zone, for example "Asia/Tokyo". Defaults to the trip time zone.');

export const currency = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'Expected an ISO 4217 currency code such as "JPY".')
  .describe('ISO 4217 currency code, for example "JPY".');

export const MoneySchema = z
  .strictObject({
    amount: z.number().min(0).max(1e9).describe('Total amount in major units, e.g. 129.5.'),
    currency,
  })
  .meta({ id: 'Money', description: 'What it costs in total, if known.' });

export const PlaceSchema = z
  .strictObject({
    name: text(200).optional().describe('Name, e.g. "Hotel Gracery Shinjuku" or "Haneda".'),
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{2,8}$/)
      .optional()
      .describe('IATA airport or station code, e.g. "HND".'),
    address: text(300).optional().describe('Street address as written in the booking.'),
    terminal: text(20)
      .optional()
      .describe('Flights only: the terminal at this airport, e.g. "2" or "I".'),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .superRefine((place, ctx) => {
    if (place.name === undefined && place.address === undefined && place.code === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Give the place a name, an address or a code.' });
    }
    if ((place.lat === undefined) !== (place.lng === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [place.lat === undefined ? 'lat' : 'lng'],
        message: 'Give both lat and lng, or neither.',
      });
    }
  })
  .meta({ id: 'Place', description: 'A place. Give at least a name or an address.' });

export const ITEM_KINDS = [
  'flight',
  'lodging',
  'transport',
  'activity',
  'restaurant',
  'note',
] as const;

export const TRANSPORT_MODES = ['train', 'bus', 'ferry', 'car', 'taxi', 'other'] as const;

/** How settled an item is. The app infers it when it is missing. */
export const ITEM_STATUSES = ['booked', 'planned', 'maybe'] as const;

/** A rough time for items without an exact one. */
export const TIMES_OF_DAY = ['morning', 'afternoon', 'evening', 'night'] as const;

/** Fields that only make sense for some kinds. Everything else fits every kind. */
const KIND_FIELDS = {
  mode: ['transport'],
  carrier: ['flight', 'transport'],
  number: ['flight', 'transport'],
  from: ['flight', 'transport'],
  to: ['flight', 'transport'],
  seat: ['flight', 'transport'],
  place: ['lodging', 'activity', 'restaurant', 'note'],
  room: ['lodging'],
  partySize: ['restaurant'],
} as const satisfies Record<string, readonly (typeof ITEM_KINDS)[number][]>;

// One flat object rather than a union per kind: the JSON Schema stays a third
// of the size, which matters because assistants load it into every chat.
export const ItemSchema = z
  .strictObject({
    kind: z
      .enum(ITEM_KINDS)
      .describe(
        'Use "activity" for sights, tours and tickets, and "note" for tips without a booking.',
      ),
    title: text(200).describe('Short title, e.g. "Tokyo to Kyoto" or "teamLab Planets".'),
    start: moment
      .optional()
      .describe(
        'Local start: "YYYY-MM-DDTHH:MM", "YYYY-MM-DD" when the time is unknown, or "HH:MM" inside a day. Check-in for lodging, departure for travel.',
      ),
    end: moment
      .optional()
      .describe(
        'Local end in the same formats as start. Check-out for lodging, arrival for travel.',
      ),
    startTz: timeZone.optional(),
    endTz: timeZone.optional(),
    status: z
      .enum(ITEM_STATUSES)
      .optional()
      .describe(
        '"booked" when reserved or paid, "planned" when decided but not booked, "maybe" when the user is unsure.',
      ),
    timeOfDay: z
      .enum(TIMES_OF_DAY)
      .optional()
      .describe('Rough time when there is no exact one, e.g. whale watching in the "morning".'),
    durationMinutes: z
      .int()
      .min(1)
      .max(14 * 24 * 60)
      .optional()
      .describe('How long it takes, when there is no end. Helps schedule ideas later.'),
    confirmation: text(64).optional().describe('Booking or confirmation code, e.g. "K7Q2XZ".'),
    provider: text(100)
      .optional()
      .describe('Who the booking is with, e.g. "Booking.com", "JR East", "Klook".'),
    price: MoneySchema.optional(),
    url: z.httpUrl().max(2000).optional().describe('A link to the booking or the place.'),
    notes: text(2000).optional().describe('Anything else worth keeping, in plain text.'),
    place: PlaceSchema.optional().describe('Where it is. Not for flights and transport.'),
    mode: z
      .enum(TRANSPORT_MODES)
      .optional()
      .describe('Transport only, and required there. Use "car" for rentals and transfers.'),
    carrier: text(100)
      .optional()
      .describe('Flights and transport: airline or operator, e.g. "ANA" or "JR Central".'),
    number: text(20)
      .optional()
      .describe('Flights and transport: flight or service number, e.g. "NH 106".'),
    from: PlaceSchema.optional().describe('Flights and transport: where it departs.'),
    to: PlaceSchema.optional().describe('Flights and transport: where it arrives.'),
    seat: text(40).optional().describe('Flights and transport: seat, e.g. "12A" or "Car 7, 12E".'),
    room: text(100).optional().describe('Lodging only: room type, e.g. "Standard Twin".'),
    partySize: z.int().min(1).max(100).optional().describe('Restaurants only: number of people.'),
  })
  .superRefine((item, ctx) => {
    if (item.kind === 'transport' && item.mode === undefined) {
      ctx.addIssue({ code: 'custom', path: ['mode'], message: 'Transport needs a mode.' });
    }
    if (item.timeOfDay !== undefined && item.start !== undefined && /\d:\d\d/.test(item.start)) {
      ctx.addIssue({
        code: 'custom',
        path: ['timeOfDay'],
        message: 'Give either an exact start time or a time of day, not both.',
      });
    }
    for (const [field, kinds] of Object.entries(KIND_FIELDS)) {
      if (item[field as keyof typeof item] === undefined) continue;
      if (!(kinds as readonly string[]).includes(item.kind)) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: `"${field}" is only for ${kinds.join(' and ')} items.`,
        });
      }
    }
  })
  .meta({ id: 'Item', description: 'One thing on the itinerary.' });

export const DaySchema = z.strictObject({
  date: localDate,
  title: text(200).optional().describe('Theme of the day, e.g. "Arashiyama and Gion".'),
  items: z
    .array(ItemSchema)
    .max(LIMITS.itemsPerDay)
    .describe('What happens this day, in order. Lodging goes on the check-in day.'),
});

export const TravelerSchema = z.strictObject({
  name: text(100),
});

export const TripSchema = z
  .strictObject({
    title: text(200).describe('Trip name, e.g. "Japan in spring".'),
    destination: text(200).optional().describe('Main destination, e.g. "Tokyo and Kyoto".'),
    start: localDate
      .optional()
      .describe('First day of the trip, YYYY-MM-DD. Leave out with end when not decided yet.'),
    end: localDate.optional().describe('Last day of the trip, YYYY-MM-DD.'),
    tz: timeZone.optional().describe('Main IANA time zone of the destination, e.g. "Asia/Tokyo".'),
    currency: currency.optional().describe('Main currency for the trip, e.g. "JPY".'),
    travelers: z.array(TravelerSchema).max(LIMITS.travelers).optional(),
    notes: text(4000).optional(),
    days: z
      .array(DaySchema)
      .max(LIMITS.tripDays)
      .default([])
      .describe('Days with plans, in order. Days without plans can be left out.'),
    ideas: z
      .array(ItemSchema)
      .max(LIMITS.ideas)
      .optional()
      .describe(
        'Things to do that have no day yet, e.g. "whale watching" or "the zoo". No start or end; use timeOfDay and durationMinutes if known. Something tied to a day goes on that day with status "maybe" instead.',
      ),
  })
  .superRefine((trip, ctx) => {
    if ((trip.start === undefined) !== (trip.end === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [trip.start === undefined ? 'start' : 'end'],
        message: 'Give both start and end, or neither when the dates are not decided.',
      });
    } else if (trip.start !== undefined && trip.end !== undefined && trip.start > trip.end) {
      ctx.addIssue({ code: 'custom', path: ['end'], message: 'The trip ends before it starts.' });
    }
    if (trip.days.length === 0 && !trip.ideas?.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['days'],
        message: 'A trip needs at least one day or one idea.',
      });
    }
    trip.ideas?.forEach((idea, i) => {
      for (const key of ['start', 'end'] as const) {
        if (idea[key] === undefined) continue;
        ctx.addIssue({
          code: 'custom',
          path: ['ideas', i, key],
          message: 'Ideas have no date or time. Put it on its day with status "maybe" instead.',
        });
      }
    });
    let total = 0;
    trip.days.forEach((day, d) => {
      const { start, end } = trip;
      if (start !== undefined && end !== undefined && (day.date < start || day.date > end)) {
        ctx.addIssue({
          code: 'custom',
          path: ['days', d, 'date'],
          message: `The day ${day.date} is outside the trip (${start} to ${end}).`,
        });
      }
      total += day.items.length;
      day.items.forEach((item, i) => checkItem(item, ['days', d, 'items', i], ctx, day.date));
    });
    if (total > LIMITS.items) {
      ctx.addIssue({
        code: 'custom',
        path: ['days'],
        message: `A trip can hold at most ${LIMITS.items} items.`,
      });
    }
  })
  .describe('A whole trip itinerary.');

export const TripHintSchema = z
  .strictObject({
    title: text(200).optional(),
    start: localDate.optional(),
    end: localDate.optional(),
  })
  .describe("Which of the user's trips this belongs to, if known.");

export const AdditionsSchema = z
  .strictObject({
    items: z
      .array(ItemSchema)
      .min(1)
      .max(LIMITS.additions)
      .describe(
        'Bookings, plans or ideas to add. Give a start with a full date to place an item on that day; leave start out to add it as an idea without a day.',
      ),
    trip: TripHintSchema.optional(),
  })
  .superRefine((input, ctx) => {
    input.items.forEach((item, i) => {
      if (item.start === undefined) {
        if (item.end !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['items', i, 'end'],
            message: 'An item with an end also needs a start.',
          });
        }
      } else if (normalizeMoment(item.start) === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'start'],
          message: 'Give the start with its date, as YYYY-MM-DD or YYYY-MM-DDTHH:MM.',
        });
      } else {
        checkItem(item, ['items', i], ctx);
      }
    });
  });

export type Money = z.output<typeof MoneySchema>;
export type Place = z.output<typeof PlaceSchema>;
export type Item = z.output<typeof ItemSchema>;
export type ItemKind = Item['kind'];
export type TransportMode = (typeof TRANSPORT_MODES)[number];
export type Day = z.output<typeof DaySchema>;
export type Traveler = z.output<typeof TravelerSchema>;
export type Trip = z.output<typeof TripSchema>;
export type TripHint = z.output<typeof TripHintSchema>;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];
export type Additions = z.output<typeof AdditionsSchema>;

type Ctx = z.RefinementCtx;

/** Checks that need more than one field of an item. */
function checkItem(
  item: z.output<typeof ItemSchema>,
  path: PropertyKey[],
  ctx: Ctx,
  onDate?: string,
) {
  const start = item.start === undefined ? undefined : normalizeMoment(item.start, onDate);
  if (onDate !== undefined && start !== undefined && start.slice(0, 10) !== onDate) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'start'],
      message: `Starts on ${start.slice(0, 10)} but is listed under ${onDate}. Move it to that day or give only the time.`,
    });
  }
  if (item.end === undefined) return;
  const end = normalizeMoment(item.end, start?.slice(0, 10) ?? onDate);
  if (end === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'end'],
      message: 'Give the end as YYYY-MM-DDTHH:MM or YYYY-MM-DD.',
    });
    return;
  }
  const sameZone = (item.endTz ?? item.startTz) === item.startTz;
  if (start !== undefined && sameZone && compareMoments(end, start) < 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'end'],
      message: `Ends (${end}) before it starts (${start}). Give the full end date if it ends on a later day.`,
    });
  }
}

/** Compares normalized moments; a bare date sorts before times on that date. */
function compareMoments(a: string, b: string): number {
  const da = a.slice(0, 10);
  const db = b.slice(0, 10);
  if (da !== db) return da < db ? -1 : 1;
  if (a.length === 10 || b.length === 10) return 0;
  return a < b ? -1 : a > b ? 1 : 0;
}
