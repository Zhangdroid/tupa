import { z } from 'zod';
import { type FlightSource, readJson, SourceError } from './contracts';

const end = z.object({
  airport: z.object({
    iata: z.string().nullish(),
    name: z.string().min(1),
    municipalityName: z.string().nullish(),
    location: z.object({ lat: z.number(), lon: z.number() }).nullish(),
    timeZone: z.string().min(1),
  }),
  /** `2026-12-22 10:30+09:00`, on the clock of the airport. */
  scheduledTime: z.object({ local: z.string().regex(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/) }),
  terminal: z.string().nullish(),
});
const leg = z.object({
  number: z.string().min(1),
  airline: z.object({ name: z.string().min(1) }).nullish(),
  departure: end,
  arrival: end,
});

const read = ({ airport, scheduledTime: { local }, terminal }: z.infer<typeof end>) => ({
  airport: airport.name,
  ...(airport.iata && { code: airport.iata }),
  ...(airport.municipalityName && { city: airport.municipalityName }),
  ...(airport.location && {
    latitude: airport.location.lat,
    longitude: airport.location.lon,
  }),
  timeZone: airport.timeZone,
  day: local.slice(0, 10),
  time: local.slice(11, 16),
  ...(terminal && { terminal: terminal.slice(0, 40) }),
});

/** Schedules by number and day, with a key from API.Market. Only the number and the day are sent. */
export function aeroDataBox(key: string, transport: typeof fetch = fetch): FlightSource {
  return {
    name: 'AeroDataBox',
    async find({ number, day }) {
      const url = new URL(
        `https://prod.api.market/api/v1/aedbx/aerodatabox/flights/number/${encodeURIComponent(number)}/${day}`,
      );
      let found: unknown;
      try {
        found = await readJson(transport, url, { 'x-api-market-key': key });
      } catch (error) {
        // It has no such flight, and says so in one of several ways.
        const isEmpty = error instanceof SourceError && [204, 404].includes(error.status);
        if (!isEmpty && !(error instanceof SyntaxError)) throw error;
      }
      const items = z
        .array(z.unknown())
        .catch([])
        .parse(found)
        // A leg without an airport or a time is of no use, and must not hide the others.
        .flatMap((one) => leg.safeParse(one).data ?? [])
        .map(({ number: written, airline, departure, arrival }) => ({
          number: written,
          ...(airline && { airline: airline.name }),
          from: read(departure),
          to: read(arrival),
        }))
        // It also lists flights that arrive on this day.
        .filter(({ from }) => from.day === day)
        .sort((a, b) => a.from.time.localeCompare(b.from.time));
      return { items, source: 'AeroDataBox', sourceUrl: 'https://aerodatabox.com/' };
    },
  };
}
