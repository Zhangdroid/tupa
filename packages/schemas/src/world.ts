import { z } from 'zod';

/** Facts about the world outside a person's records. Every one of them is optional to an app. */
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const web = z.url({ protocol: /^https$/ }).max(2048);
const name = z.string().trim().min(1).max(300);

/** What this server can look up. An app hides what is missing. */
export const worldCapabilities = z.object({
  photos: z.boolean(),
  places: z.boolean(),
  weather: z.boolean(),
  weatherDays: z.boolean().default(false),
  /** Older servers do not know it. */
  landmarks: z.boolean().default(false),
  rates: z.boolean().default(false),
  flights: z.boolean().default(false),
  pages: z.boolean().default(false),
});

/**
 * A photo and whom to thank for it. An app keeps this with the record that shows it, so the photo
 * is searched for only once.
 */
export const worldPhoto = z.object({
  id: name,
  /** The full picture. Add the size with the parameters of its source. */
  url: web,
  width: z.int().positive(),
  height: z.int().positive(),
  /** Stands in while the picture loads. */
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  alt: z.string().max(1000).optional(),
  author: name,
  authorUrl: web,
  source: name,
  sourceUrl: web,
});
export const worldPhotoQuery = z.object({ q: name });
export const worldPhotos = z.object({ items: z.array(worldPhoto) });
export const worldPhotoUse = z.object({ id: name });

export const worldPlace = z.object({
  name,
  /** The address or region, in one line. */
  detail: z.string().max(500).optional(),
  latitude,
  longitude,
});
export const worldPlaceQuery = z.object({
  q: name,
  language: z
    .string()
    .regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
    .default('en'),
  /** Places near this point come first. */
  latitude: z.coerce.number().pipe(latitude).optional(),
  longitude: z.coerce.number().pipe(longitude).optional(),
});
export const worldPlaces = z.object({ items: z.array(worldPlace) });

export const weatherConditions = [
  'clear',
  'partly-cloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'thunder',
] as const;
export const weatherCondition = z.enum(weatherConditions);
export const worldWeatherQuery = z.object({
  latitude: z.coerce.number().pipe(latitude),
  longitude: z.coerce.number().pipe(longitude),
});
/** The days of a trip, near or far. */
export const worldWeatherDaysQuery = z
  .object({ ...worldWeatherQuery.shape, start: z.iso.date(), end: z.iso.date() })
  .refine(({ start, end }) => start <= end)
  .refine(({ start, end }) => Date.parse(end) - Date.parse(start) <= 61 * 86_400_000);
/** Days that a forecast does not reach. */
export const worldWeatherDays = z.object({
  days: z.array(
    z.object({
      day: z.iso.date(),
      high: z.number(),
      low: z.number(),
      condition: weatherCondition,
      /**
       * `measured` is how a day was. `usual` is what the last years brought at this time of the year:
       * the average temperatures and the most common sky. Never show it as a forecast.
       */
      kind: z.enum(['measured', 'usual']),
    }),
  ),
  source: name,
  sourceUrl: web,
});
/** Temperatures are in degrees Celsius. */
export const worldWeather = z.object({
  now: z.object({ temperature: z.number(), condition: weatherCondition, daylight: z.boolean() }),
  /** Days of the place itself. */
  days: z.array(
    z.object({
      day: z.iso.date(),
      high: z.number(),
      low: z.number(),
      condition: weatherCondition,
    }),
  ),
  source: name,
  sourceUrl: web,
});

/** A sight by its name and position. */
export const worldLandmarkQuery = z.object({
  name,
  language: worldPlaceQuery.shape.language,
  latitude: z.coerce.number().pipe(latitude),
  longitude: z.coerce.number().pipe(longitude),
});
export const worldLandmark = z.object({
  /** Show the author and the license wherever the picture is large. */
  photo: z
    .object({
      url: web,
      smallUrl: web,
      width: z.int().positive(),
      height: z.int().positive(),
      author: name,
      license: name,
      licenseUrl: web,
      sourceUrl: web,
    })
    .optional(),
  summary: z.object({ text: z.string().max(1200), url: web }).optional(),
});
/** Nothing when no sight nearby has exactly this name. */
export const worldLandmarks = z.object({ item: worldLandmark.nullable() });

const currency = z.string().regex(/^[A-Z]{3}$/);
/** Exchange rates of one currency against another on some days. */
export const worldRateQuery = z
  .object({ from: currency, to: currency, start: z.iso.date(), end: z.iso.date() })
  .refine(({ from, to, start, end }) => from !== to && start <= end)
  // Two years, so that one question stays small.
  .refine(({ start, end }) => Date.parse(end) - Date.parse(start) <= 731 * 86_400_000);
export const worldRates = z.object({
  /** How much one unit of `from` is in `to`. In order, without days on which banks set none. */
  days: z.array(z.object({ day: z.iso.date(), rate: z.number().positive() })),
  source: name,
  sourceUrl: web,
});

/** A flight as people write it, such as `NH 106`, on the day that it leaves. */
export const worldFlightQuery = z.object({
  number: z
    .string()
    .transform((text) => text.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().regex(/^(?=.?[A-Z])[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/)),
  day: z.iso.date(),
});
/** An airport with the day and the time on its own clock. */
const worldFlightEnd = z.object({
  airport: name,
  /** Such as `HND`. */
  code: z.string().max(4).optional(),
  city: name.optional(),
  latitude: latitude.optional(),
  longitude: longitude.optional(),
  timeZone: z.string().min(1).max(100),
  day: z.iso.date(),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  terminal: z.string().max(40).optional(),
});
export const worldFlight = z.object({
  number: name,
  airline: name.optional(),
  from: worldFlightEnd,
  to: worldFlightEnd,
});
/** Several when one number has several legs that day. Empty when there is no such flight. */
export const worldFlights = z.object({
  items: z.array(worldFlight),
  source: name,
  sourceUrl: web,
});

/** A page that a person wants to keep, or a picture on it. */
export const worldPageQuery = z.object({
  url: z.url({ protocol: /^https?$/ }).max(2048),
  as: z.enum(['page', 'picture']).default('page'),
});
/**
 * Why a page did not come. `private` means that the address does not lead to the public web, and
 * `closed` that the site wants a sign-in or does not let programs in.
 */
export const worldPageProblem = z.enum([
  'page_private',
  'page_missing',
  'page_closed',
  'page_unreachable',
  'page_too_large',
  'page_wrong_type',
]);
export type WorldPageQuery = z.infer<typeof worldPageQuery>;
export type WorldPageProblem = z.infer<typeof worldPageProblem>;
export type WorldFlightQuery = z.infer<typeof worldFlightQuery>;
export type WorldFlight = z.infer<typeof worldFlight>;
export type WorldFlights = z.infer<typeof worldFlights>;
export type WorldRateQuery = z.infer<typeof worldRateQuery>;
export type WorldRates = z.infer<typeof worldRates>;
export type WorldCapabilities = z.infer<typeof worldCapabilities>;
export type WorldPhoto = z.infer<typeof worldPhoto>;
export type WorldPlace = z.infer<typeof worldPlace>;
export type WorldPlaceQuery = z.infer<typeof worldPlaceQuery>;
export type WorldLandmark = z.infer<typeof worldLandmark>;
export type WorldLandmarkQuery = z.infer<typeof worldLandmarkQuery>;
export type WeatherCondition = z.infer<typeof weatherCondition>;
export type WorldWeatherDays = z.infer<typeof worldWeatherDays>;
export type WorldWeather = z.infer<typeof worldWeather>;
