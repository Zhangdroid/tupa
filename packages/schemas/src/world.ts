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

export type WorldCapabilities = z.infer<typeof worldCapabilities>;
export type WorldPhoto = z.infer<typeof worldPhoto>;
export type WorldPlace = z.infer<typeof worldPlace>;
export type WorldPlaceQuery = z.infer<typeof worldPlaceQuery>;
export type WeatherCondition = z.infer<typeof weatherCondition>;
export type WorldWeather = z.infer<typeof worldWeather>;
