// Offline aviation reference data: airlines by code and airports with their
// time zones. Lives behind its own entry point, `@tupa/core/aviation`, so the
// data is only loaded by code that needs it. See SOURCES.md for provenance;
// regenerate with `pnpm --filter @tupa/core data:aviation`.

import airlineRows from './airlines.json';
import airportData from './airports.json';

export type AviationLocale = 'en' | 'zh-Hans' | 'zh-Hant' | 'ja' | 'ko' | 'fr' | 'de' | 'es';

export type Airline = {
  /** Two-character IATA designator, e.g. `UA` or `9C`. */
  iata: string;
  /** Three-letter ICAO designator, e.g. `UAL`. */
  icao?: string;
  /** English name. */
  name: string;
  /** Names that differ from the English one. */
  names?: Partial<Record<AviationLocale, string>>;
};

export type Airport = {
  iata: string;
  icao?: string;
  name: string;
  city: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  lat: number;
  lng: number;
  /** IANA time zone. */
  tz: string;
};

export type FlightNumber = { carrier: string; number: string };

// ------------------------------------------------------------------ data

type AirlineRow = [iata: string, icao: string, name: string, names?: Airline['names']];
type AirportRow = [
  iata: string,
  icao: string,
  name: string,
  city: string,
  country: string,
  lat: number,
  lng: number,
  zone: number,
  size: number,
  keywords?: string,
];

type AirlineEntry = {
  airline: Airline;
  /** Folded English name. */
  en: string;
  /** Folded localized names. */
  names: Partial<Record<AviationLocale, string>>;
};

type AirportEntry = {
  airport: Airport;
  /** 0 large, 1 medium, 2 small. */
  size: number;
  name: string;
  city: string;
  keywords: string[];
};

let airlines: AirlineEntry[] | undefined;
let airlinesByCode: Map<string, Airline> | undefined;
let airports: AirportEntry[] | undefined;
let airportsByCode: Map<string, Airport> | undefined;

function loadAirlines(): AirlineEntry[] {
  if (airlines) return airlines;
  airlines = (airlineRows as unknown as AirlineRow[]).map(([iata, icao, name, names]) => {
    const airline: Airline = { iata, name };
    if (icao) airline.icao = icao;
    if (names) airline.names = names;
    const folded: Partial<Record<AviationLocale, string>> = {};
    for (const [locale, value] of Object.entries(names ?? {})) {
      folded[locale as AviationLocale] = fold(value);
    }
    return { airline, en: fold(name), names: folded };
  });
  return airlines;
}

function airlineIndex(): Map<string, Airline> {
  if (airlinesByCode) return airlinesByCode;
  airlinesByCode = new Map();
  // Rows are ordered by notability, so the first airline to claim a code keeps it.
  for (const { airline } of loadAirlines()) {
    if (!airlinesByCode.has(airline.iata)) airlinesByCode.set(airline.iata, airline);
    if (airline.icao && !airlinesByCode.has(airline.icao)) {
      airlinesByCode.set(airline.icao, airline);
    }
  }
  return airlinesByCode;
}

function loadAirports(): AirportEntry[] {
  if (airports) return airports;
  const { zones, rows } = airportData as unknown as { zones: string[]; rows: AirportRow[] };
  airports = rows.map(([iata, icao, name, city, country, lat, lng, zone, size, keywords]) => {
    const airport: Airport = { iata, name, city, country, lat, lng, tz: zones[zone] ?? 'UTC' };
    if (icao) airport.icao = icao;
    return {
      airport,
      size,
      name: fold(name),
      city: fold(city),
      keywords: keywords ? keywords.split('|').map(fold).filter(Boolean) : [],
    };
  });
  return airports;
}

function airportIndex(): Map<string, Airport> {
  if (airportsByCode) return airportsByCode;
  airportsByCode = new Map();
  for (const { airport } of loadAirports()) {
    airportsByCode.set(airport.iata, airport);
    if (airport.icao && !airportsByCode.has(airport.icao)) {
      airportsByCode.set(airport.icao, airport);
    }
  }
  return airportsByCode;
}

/** Every airport, largest first. */
export function allAirports(): Airport[] {
  return loadAirports().map((entry) => entry.airport);
}

/** Every airline, most notable first. */
export function allAirlines(): Airline[] {
  return loadAirlines().map((entry) => entry.airline);
}

// ------------------------------------------------------------- text

const LETTERS: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};

/** Lowercase, without diacritics or punctuation, words separated by one space. */
function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßæœøłđðþı]/g, (c) => LETTERS[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** True when `query` starts `text` or one of its words. Scripts written without spaces match anywhere. */
function startsWord(text: string, query: string): boolean {
  if (text.startsWith(query) || text.includes(` ${query}`)) return true;
  return CJK.test(query) && text.includes(query);
}

/** An airline or flight code as typed: no spaces, uppercase. */
function codeOf(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\s-]+/g, '')
    .toUpperCase();
}

function resolveLocale(locale: string): AviationLocale {
  const [language = '', ...rest] = locale.replace(/_/g, '-').split('-');
  const tags = rest.map((tag) => tag.toLowerCase());
  switch (language.toLowerCase()) {
    case 'zh':
      return tags.includes('hant') || tags.some((t) => t === 'tw' || t === 'hk' || t === 'mo')
        ? 'zh-Hant'
        : 'zh-Hans';
    case 'ja':
      return 'ja';
    case 'ko':
      return 'ko';
    case 'fr':
      return 'fr';
    case 'de':
      return 'de';
    case 'es':
      return 'es';
    default:
      return 'en';
  }
}

/** Keeps the best tier per item and returns items by tier, then by `order`, then by data order. */
function ranked<T>(
  scored: { item: T; tier: number; order: number; index: number }[],
  limit: number,
) {
  return scored
    .sort((a, b) => a.tier - b.tier || a.order - b.order || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map((s) => s.item);
}

// ------------------------------------------------------------- airlines

/** An airline by its IATA (`UA`) or ICAO (`UAL`) code, ignoring case. */
export function airlineByCode(code: string): Airline | undefined {
  const key = codeOf(code);
  if (key.length !== 2 && key.length !== 3) return undefined;
  return airlineIndex().get(key);
}

/** The airline's name in `locale` (a BCP 47 tag such as `zh-Hant-TW`), or its English name. */
export function airlineName(airline: Airline, locale: string): string {
  const resolved = resolveLocale(locale);
  return (resolved === 'en' ? undefined : airline.names?.[resolved]) ?? airline.name;
}

/**
 * Airlines matching `query`: an exact code first, then code prefixes, then
 * names starting with it, then names with a word starting with it. Names in
 * English and in `locale` outrank names in other languages.
 */
export function searchAirlines(query: string, locale: string, limit = 8): Airline[] {
  const text = fold(query);
  if (!text) return [];
  const code = codeOf(query);
  const isCode = /^[A-Z0-9]{1,3}$/.test(code);
  const own = resolveLocale(locale);

  const scored: { item: Airline; tier: number; order: number; index: number }[] = [];
  loadAirlines().forEach((entry, index) => {
    const { airline } = entry;
    const primary = [entry.en, entry.names[own]].filter((n): n is string => Boolean(n));
    const others = Object.entries(entry.names)
      .filter(([key]) => key !== own)
      .map(([, value]) => value);
    let tier: number | undefined;
    if (isCode && (airline.iata === code || airline.icao === code)) tier = 0;
    else if (isCode && (airline.iata.startsWith(code) || airline.icao?.startsWith(code))) tier = 1;
    else if (primary.some((n) => n.startsWith(text))) tier = 2;
    else if (primary.some((n) => startsWord(n, text))) tier = 3;
    else if (others.some((n) => startsWord(n, text))) tier = 4;
    if (tier !== undefined) scored.push({ item: airline, tier, order: 0, index });
  });
  return ranked(scored, limit);
}

// ------------------------------------------------------------- airports

/** An airport by its IATA (`SFO`) or ICAO (`KSFO`) code, ignoring case. */
export function airportByCode(code: string): Airport | undefined {
  const key = codeOf(code);
  if (key.length !== 3 && key.length !== 4) return undefined;
  return airportIndex().get(key);
}

/**
 * Airports matching `query`: an exact code first, then cities starting with
 * it, then airports with a word in their name or city starting with it. Within
 * each group, larger airports come first.
 */
export function searchAirports(query: string, limit = 8): Airport[] {
  const text = fold(query);
  if (!text) return [];
  const code = codeOf(query);
  const isCode = /^[A-Z]{3,4}$/.test(code);
  const isCodePrefix = /^[A-Z]{1,2}$/.test(code);

  const scored: { item: Airport; tier: number; order: number; index: number }[] = [];
  loadAirports().forEach((entry, index) => {
    const { airport } = entry;
    let tier: number | undefined;
    let order = entry.size;
    if (isCode && (airport.iata === code || airport.icao === code)) tier = 0;
    else if (entry.city.startsWith(text)) tier = 1;
    else if (entry.keywords.some((k) => k.startsWith(text))) {
      // Another name for the city, such as Tokyo for Narita.
      tier = 1;
      order += 0.5;
    } else if (
      startsWord(entry.name, text) ||
      startsWord(entry.city, text) ||
      entry.keywords.some((k) => startsWord(k, text))
    ) {
      tier = 2;
    } else if (isCodePrefix && airport.iata.startsWith(code)) tier = 3;
    if (tier !== undefined) scored.push({ item: airport, tier, order, index });
  });
  return ranked(scored, limit);
}

// ------------------------------------------------------------- flight numbers

const FLIGHT = /^([A-Z]{2}|[A-Z]\d|\d[A-Z])(\d{1,4})([A-Z])?$/;

/**
 * Reads a flight number such as `UA837`, `ua 837`, `9C8899` or `BA286A`.
 * Leading zeros are dropped (`UA0837` is `UA 837`); a letter suffix stays on
 * the number.
 */
export function parseFlightNumber(input: string): FlightNumber | undefined {
  const match = FLIGHT.exec(codeOf(input));
  if (!match) return undefined;
  const [, carrier = '', digits = '', suffix = ''] = match;
  const number = digits.replace(/^0+/, '');
  if (!number) return undefined;
  return { carrier, number: number + suffix };
}

/** `UA 837`. */
export function formatFlightNumber({ carrier, number }: FlightNumber): string {
  return `${carrier} ${number}`;
}
