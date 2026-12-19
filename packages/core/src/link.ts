// Import links: `https://tupa.one/i#3.<data>`.
//
// `3` is the format version. `<data>` is the JSON of an `ImportPayload`,
// UTF-8 encoded, compressed with raw DEFLATE (RFC 1951) and written as
// unpadded base64url. The payload sits in the fragment, so it never reaches a
// server: the page at tupa.one/i only hands it to the app.
//
// The schemas are strict, so an app rejects fields it does not know. Any
// change to the payload therefore bumps the version, and the decoder keeps
// reading every older version by upgrading it to the current shape. An app
// that sees a newer version asks the user to update.
//
// Versions:
// 1. `trip` and `bookings` (dated items for an existing trip).
// 2. Trips may have ideas and no dates; items may have a status, a time of
//    day and a duration; `bookings` became `add`, whose items may be undated;
//    and `expenses` is new.

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

import { fromBase64Url, toBase64Url } from './base64url';
import { DEFAULT_CONFIG, linkBase } from './config';
import type { Expenses } from './expense';
import type { Additions, Trip } from './itinerary';
import { parseAdditions, parseExpenses, parseTrip, type Result } from './validate';

/** Base of links for the default deployment; other deployments pass `linkBase(config)`. */
export const LINK_BASE = linkBase(DEFAULT_CONFIG);
export const LINK_VERSION = 3;
/** Links longer than this may be cut off by some apps when shared as text. */
export const LINK_SOFT_LIMIT = 6000;
/** Longest link `decodeTripLink` accepts. */
export const LINK_MAX_LENGTH = 200_000;
/** Largest JSON a link may inflate to; guards against compression bombs. */
export const LINK_MAX_JSON_BYTES = 1_000_000;

/**
 * What an import link carries: a whole trip, items (bookings, plans or ideas)
 * to add to a trip, or expenses to add to a trip.
 */
export type ImportPayload =
  | { type: 'trip'; trip: Trip }
  | ({ type: 'add' } & Additions)
  | ({ type: 'expenses' } & Expenses);

export type ImportType = ImportPayload['type'];

export interface EncodedLink {
  url: string;
  /** `url.length`, for convenience. */
  length: number;
  /** Size of the uncompressed JSON in bytes. */
  jsonBytes: number;
  /** Whether the link is longer than `LINK_SOFT_LIMIT`. */
  long: boolean;
  /**
   * Whether `decodeTripLink` would refuse the link as too large. Never hand
   * out such a link: ask for a smaller payload instead.
   */
  tooLarge: boolean;
}

/** Encodes a payload that has already been validated and normalized. */
export function encodeTripLink(payload: ImportPayload, base: string = LINK_BASE): EncodedLink {
  const json = strToU8(JSON.stringify(payload));
  const data = toBase64Url(deflateSync(json, { level: 9 }));
  const url = `${base}#${LINK_VERSION}.${data}`;
  return {
    url,
    length: url.length,
    jsonBytes: json.length,
    long: url.length > LINK_SOFT_LIMIT,
    tooLarge: url.length > LINK_MAX_LENGTH || json.length > LINK_MAX_JSON_BYTES,
  };
}

/**
 * Decodes and validates an import link. Accepts the full URL, any URL whose
 * fragment holds the payload (such as a custom scheme), or the bare fragment.
 * Never throws.
 */
export function decodeTripLink(link: string): Result<ImportPayload> {
  const text = link.trim();
  if (text.length > LINK_MAX_LENGTH) return fail('too-large', 'The link is too long.');
  const hash = text.indexOf('#');
  const fragment = hash >= 0 ? text.slice(hash + 1) : text;
  const dot = fragment.indexOf('.');
  if (dot <= 0) return fail('malformed', 'The link has no Tupa data.');
  const versionText = fragment.slice(0, dot);
  if (!/^\d{1,6}$/.test(versionText)) return fail('malformed', 'The link has no Tupa data.');
  const version = Number(versionText);
  if (version < 1) return fail('malformed', 'The link has no Tupa data.');
  if (version > LINK_VERSION) {
    return fail(
      'unsupported-version',
      `This link needs a newer version of Tupa (format ${version}).`,
    );
  }

  const compressed = fromBase64Url(fragment.slice(dot + 1));
  if (!compressed || compressed.length === 0) return fail('malformed', 'The link is damaged.');

  let json: string;
  try {
    // One spare byte tells a payload that fills the buffer from one that overflows it.
    const out = inflateSync(compressed, { out: new Uint8Array(LINK_MAX_JSON_BYTES + 1) });
    if (out.length > LINK_MAX_JSON_BYTES) return fail('too-large', 'The link holds too much data.');
    json = strFromU8(out);
  } catch {
    return fail('malformed', 'The link is damaged.');
  }

  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return fail('malformed', 'The link is damaged.');
  }
  if (typeof data !== 'object' || data === null) return fail('malformed', 'The link is damaged.');

  return parsePayload(version === 1 ? upgradeFromV1(data) : data);
}

/** Validates and normalizes a payload in the current shape. */
export function parsePayload(data: unknown): Result<ImportPayload> {
  if (typeof data !== 'object' || data === null) return fail('malformed', 'The link is damaged.');
  const { type, ...rest } = data as { type?: unknown };
  if (type === 'trip') {
    const trip = parseTrip((rest as { trip?: unknown }).trip);
    return trip.ok ? { ok: true, value: { type, trip: trip.value } } : trip;
  }
  if (type === 'add') {
    const additions = parseAdditions(rest);
    return additions.ok ? { ok: true, value: { type, ...additions.value } } : additions;
  }
  if (type === 'expenses') {
    const expenses = parseExpenses(rest);
    return expenses.ok ? { ok: true, value: { type, ...expenses.value } } : expenses;
  }
  return fail('malformed', 'The link has no Tupa data.');
}

/**
 * Version 1 trips fit as they are; `bookings` became `add`. Version 2 fits
 * version 3 as it is: places only gained `terminal`.
 */
function upgradeFromV1(data: object): unknown {
  const { type, bookings, ...rest } = data as { type?: unknown; bookings?: unknown };
  return type === 'bookings' ? { type: 'add', items: bookings, ...rest } : data;
}

function fail(
  code: 'malformed' | 'unsupported-version' | 'too-large',
  message: string,
): Result<never> {
  return { ok: false, code, message, issues: [] };
}
