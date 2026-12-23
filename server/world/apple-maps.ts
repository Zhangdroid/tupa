import { z } from 'zod';
import { type PlaceSource, readJson, SourceError } from './contracts';

export interface AppleMapsKey {
  team: string;
  id: string;
  /** The contents of the .p8 file. Line breaks may be written as `\n`. */
  secret: string;
}
const token = z.object({ accessToken: z.string(), expiresInSeconds: z.number() });
const found = z.object({
  results: z.array(
    z.object({
      displayLines: z.array(z.string()).min(1),
      // Suggested searches, such as "museums nearby", have no location.
      location: z
        .union([
          z.object({ lat: z.number(), lng: z.number() }),
          z
            .object({ latitude: z.number(), longitude: z.number() })
            .transform(({ latitude, longitude }) => ({ lat: latitude, lng: longitude })),
        ])
        .optional(),
    }),
  ),
});

const encode = (value: Uint8Array | string) =>
  btoa(
    String.fromCharCode(...(typeof value === 'string' ? new TextEncoder().encode(value) : value)),
  )
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

async function signed({ team, id, secret }: AppleMapsKey, now: number) {
  const body = secret.replaceAll('\\n', '\n').replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(body), (c) => c.charCodeAt(0)),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const issued = Math.floor(now / 1000);
  const text = [
    { alg: 'ES256', kid: id, typ: 'JWT' },
    { iss: team, iat: issued, exp: issued + 1200, scope: 'server_api' },
  ]
    .map((part) => encode(JSON.stringify(part)))
    .join('.');
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(text),
  );
  return `${text}.${encode(new Uint8Array(signature))}`;
}

/** Suggestions from Apple Maps, including hotels and restaurants. */
export function appleMaps(key: AppleMapsKey, transport: typeof fetch = fetch): PlaceSource {
  const host = 'https://maps-api.apple.com';
  let access: { value: string; until: number } | undefined;
  const authorize = async () => {
    const now = Date.now();
    if (!access || access.until < now) {
      const headers = { Authorization: `Bearer ${await signed(key, now)}` };
      const reply = token.parse(await readJson(transport, new URL('/v1/token', host), headers));
      access = {
        value: reply.accessToken,
        until: now + Math.max(0, reply.expiresInSeconds - 60) * 1000,
      };
    }
    return { Authorization: `Bearer ${access.value}` };
  };
  return {
    name: 'Apple Maps',
    async search({ q, language, latitude, longitude }) {
      const url = new URL('/v1/searchAutocomplete', host);
      url.searchParams.set('q', q);
      url.searchParams.set('lang', language);
      if (latitude !== undefined && longitude !== undefined)
        url.searchParams.set('searchLocation', `${latitude},${longitude}`);
      const read = async () => found.parse(await readJson(transport, url, await authorize()));
      const { results } = await read().catch((error: unknown) => {
        if (!(error instanceof SourceError) || error.status !== 401) throw error;
        access = undefined;
        return read();
      });
      return results.flatMap(({ displayLines: [name, ...detail], location }) =>
        location
          ? [
              {
                name: name!,
                ...(detail.length ? { detail: detail.join(', ') } : {}),
                latitude: location.lat,
                longitude: location.lng,
              },
            ]
          : [],
      );
    },
  };
}
