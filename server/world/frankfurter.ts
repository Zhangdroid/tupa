import type { WorldRates } from '@tupa/schemas/world';
import { z } from 'zod';
import { readJson, type RateSource } from './contracts';

const found = z.array(z.object({ date: z.iso.date(), rate: z.number().positive() }));

/** Rates of central banks, without a key. It is open source, so a server can also run its own. */
export function frankfurter(transport: typeof fetch = fetch): RateSource {
  return {
    name: 'Frankfurter',
    async between({ from, to, start, end }): Promise<WorldRates> {
      const url = new URL('https://api.frankfurter.dev/v2/rates');
      url.search = new URLSearchParams({
        base: from,
        quotes: to,
        from: start,
        to: end,
      }).toString();
      return {
        days: found
          .parse(await readJson(transport, url))
          .map(({ date, rate }) => ({ day: date, rate }))
          .sort((a, b) => a.day.localeCompare(b.day)),
        source: 'Frankfurter',
        sourceUrl: 'https://frankfurter.dev/',
      };
    },
  };
}
