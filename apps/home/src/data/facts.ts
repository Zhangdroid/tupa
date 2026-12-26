import { isHeic } from '@tupa/app-web/photo/readable';
import type { CloudRecord } from '@tupa/schemas';

type Json = null | string | number | boolean | Json[] | { [key: string]: Json };

export interface Fact {
  /** The names of the fields that lead to it, such as `itineraryV1`, `place`. */
  path: string[];
  value: string | number | boolean;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** For machines, or shown elsewhere on the sheet. The original has all of it. */
const quiet = new Set([
  ...['assetId', 'addedAt', 'color', 'width', 'height', 'version', 'scene'],
  ...['id', 'alt', 'sample', 'latitude', 'longitude', 'lat', 'lng'],
]);
/** An address inside a photo or a place is for the app. One of the thing itself, such as a bookmark, stays. */
const isAddress = (value: Json, path: string[]) =>
  path.length > 2 && typeof value === 'string' && /^https?:\/\//.test(value);
const names = ['title', 'name', 'subject', 'label'];

type Fields = { [key: string]: Json };
const isFields = (value: Json): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Who took the picture on the cover stands on the picture. It is not about the trip. */
const isPicture = (value: Json, path: string[]) =>
  path.at(-1) === 'photo' && isFields(value) && typeof value.url === 'string';

/** A place on the map also has a country, a currency and a time zone. People want its name. */
const placeIn = (value: Json) => {
  if (!isFields(value) || typeof value.name !== 'string' || typeof value.timeZone !== 'string')
    return;
  return value.name;
};

const isEmpty = (value: Json) => value === null || value === '';

/** A trip has the time zone of its own and that of its place. Entries of one list may be alike. */
const says = (one: Fact, other: Fact) =>
  (one.value === other.value &&
    one.path.at(-1) === other.path.at(-1) &&
    one.path.join() !== other.path.join()) ||
  isOnly(one, other);

/** With one place, the `destinations` of a trip only repeat its `destination`. */
const isOnly = (one: Fact, list: Fact) =>
  `${one.path.join()}s` === list.path.filter((name) => name !== 'name').join() &&
  (one.value === list.value || String(one.value).startsWith(`${list.value}, `));

/** Reads any payload, also one of an app that this page has never heard of. */
export function factsOf(payload: CloudRecord['payload'], comma = ', '): Fact[] {
  const facts: Fact[] = [];
  const walk = (value: Json, path: string[]) => {
    if (isEmpty(value) || quiet.has(path.at(-1) ?? '') || isAddress(value, path)) return;
    if (isPicture(value, path)) return;
    const place = path.length > 0 && placeIn(value);
    if (place) {
      facts.push({ path, value: place });
      return;
    }
    if (Array.isArray(value)) {
      const plain = value
        .map((entry) => placeIn(entry) ?? entry)
        .filter((entry) => typeof entry !== 'object' && !isEmpty(entry));
      const words = plain.filter((entry) => !uuid.test(String(entry)));
      if (words.length) facts.push({ path, value: words.join(comma) });
      for (const entry of value)
        if (typeof entry === 'object' && !placeIn(entry)) walk(entry, path);
      return;
    }
    if (isFields(value)) {
      for (const [key, inner] of Object.entries(value)) walk(inner, [...path, key]);
      return;
    }
    if (value === null || (typeof value === 'string' && uuid.test(value))) return;
    facts.push({ path, value });
  };
  walk(payload as Json, []);
  return facts.filter((fact, at) => !facts.slice(0, at).some((other) => says(other, fact)));
}

/** The words that a person would call it by. Nothing when the record has none. */
export function titleOf({ payload }: Pick<CloudRecord, 'payload'>, field?: string) {
  const inner = Object.values(payload).filter(
    (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
  );
  for (const values of [payload, ...inner] as Record<string, unknown>[])
    for (const name of field ? [field, ...names] : names) {
      const value = values[name];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  // A passage of a book is known by its first words.
  const text = ([payload, ...inner] as Record<string, unknown>[])
    .flatMap(({ content, excerpt }) => [content, excerpt])
    .find((value) => typeof value === 'string');
  const line = typeof text === 'string' ? text.trim().split('\n')[0]! : '';
  return line.length > 80 ? line.slice(0, 80).replace(/\s?\S*$/, '') : line || undefined;
}

/** `startDay` becomes "Start day", and `itineraryV1` "Itinerary". */
export function readable(name: string) {
  const words = name
    .replace(/V\d+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Files that a browser shows without running anything in them. */
const safe =
  /^(application\/pdf|image\/(png|jpeg|webp|gif|avif)|(video|audio)\/[\w.+-]+|text\/plain)$/;
export const opensInBrowser = (mime: string) => safe.test(mime);

/** Without a word about it, a browser reads text as if it were from Western Europe. */
export function withCharset(type: string, data: BufferSource) {
  if (type !== 'text/plain') return type;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data);
    return `${type};charset=utf-8`;
  } catch {
    return type;
  }
}

/** How a text begins, to know it by its words. Nothing for bytes that are no text after all. */
export function startOf(data: BufferSource, most = 600) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data).trim();
    if (text.includes('\0')) return '';
    return text.length > most ? `${text.slice(0, most).trimEnd()}…` : text;
  } catch {
    return '';
  }
}

/** What the bytes are, because a record may not say it, or say it wrong. */
export function sniff(bytes: Uint8Array): string | undefined {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith('%PDF-')) return 'application/pdf';
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  if (/^(II\*\0|MM\0\*)/.test(head)) return 'image/tiff';
  if (head.startsWith('RIFF') && head.slice(8) === 'WAVE') return 'audio/wav';
  if (head.startsWith('RIFF') && head.slice(8) === 'AVI ') return 'video/x-msvideo';
  if (/^FORM....AIF[FC]/s.test(head)) return 'audio/aiff';
  if (head.startsWith('ID3')) return 'audio/mpeg';
  if (head.startsWith('fLaC')) return 'audio/flac';
  if (head.startsWith('MThd')) return 'audio/midi';
  const start = String.fromCharCode(...bytes.subarray(0, 64));
  if (head.startsWith('OggS')) return start.includes('theora') ? 'video/ogg' : 'audio/ogg';
  if (head.startsWith('\x1aE\xdf\xa3'))
    return start.includes('matroska') ? 'video/x-matroska' : 'video/webm';
  if (head.startsWith('{\\rtf')) return 'application/rtf';
  // Sound without a label begins with its first frame.
  const [sync, version = 0, rate = 0xff] = bytes;
  if (sync === 0xff && rate >> 4 !== 15 && ((rate >> 2) & 3) !== 3) {
    if ((version & 0xe6) === 0xe2) return 'audio/mpeg';
    if ((version & 0xf6) === 0xf0) return 'audio/aac';
  }
  // One family of containers, told apart by the four letters of its brand.
  const [, brand] = /^....ftyp(....)/s.exec(head) ?? [];
  if (!brand) return undefined;
  if (/^avi[fs]/.test(brand)) return 'image/avif';
  if (isHeic(bytes)) return 'image/heic';
  if (brand === 'qt  ') return 'video/quicktime';
  if (brand.startsWith('3g')) return 'video/3gpp';
  if (/^M4[AB]/.test(brand)) return 'audio/mp4';
  if (/^(isom|iso\d|mp4\d|avc1|M4V|MSNV|dash)/.test(brand)) return 'video/mp4';
  return undefined;
}
