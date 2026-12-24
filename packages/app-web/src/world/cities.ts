import address from './cities.txt?url&no-inline';
import { distance } from './distance';

/** A place to travel to. Every part but the name may be missing when a person wrote it. */
export interface Place {
  name: string;
  /** Region and country in the language of the reader. */
  detail?: string | undefined;
  /** Two letters, such as `JP`. */
  country?: string | undefined;
  timeZone?: string | undefined;
  currency?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
}
interface City {
  name: string;
  chinese: string[];
  country: string;
  region: string;
  latitude: number;
  longitude: number;
  timeZone: string;
  /** What is compared with typed text. */
  keys: string[];
}

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').toLowerCase().trim();

export class Cities {
  private readonly cities: City[];
  private readonly currencies: Record<string, string>;

  /** `text` is the file written by `cities.py`, largest city first. */
  constructor(text: string) {
    const [head, ...rows] = text.trimEnd().split('\n') as [string, ...string[]];
    const { zones, currencies } = JSON.parse(head) as {
      zones: string[];
      currencies: Record<string, string>;
    };
    this.currencies = currencies;
    this.cities = rows.map((row) => {
      const [name, country, region, latitude, longitude, zone, local] = row.split('\t') as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ];
      const chinese = local ? local.split('/') : [];
      return {
        name,
        chinese,
        country,
        region,
        latitude: Number(latitude),
        longitude: Number(longitude),
        timeZone: zones[Number(zone)]!,
        keys: [fold(name), ...chinese],
      };
    });
  }

  private place(city: City, locale: string): Place {
    const country = countryName(city.country, locale);
    return {
      name: (locale === 'zh-Hans' && city.chinese[0]) || city.name,
      detail: [city.region, country].filter(Boolean).join(', '),
      country: city.country,
      timeZone: city.timeZone,
      currency: this.currencies[city.country],
      latitude: city.latitude,
      longitude: city.longitude,
    };
  }

  /**
   * The city that someone only wrote down, such as "San Diego, California, USA". Many names exist
   * twice, and Santiago is 圣地亚哥 as well, so what else is known must fit. Rather none than another.
   */
  locate({ name, country, timeZone }: Place): Place | undefined {
    const [first = ''] = name.split(/[,，、]/).map(fold);
    const city = this.cities.find(
      (one) =>
        one.keys.includes(first) &&
        (!country || one.country === country) &&
        (!timeZone || one.timeZone === timeZone),
    );
    return city && this.place(city, 'en');
  }

  /** Countries and cities whose names begin with this text, the best known first. */
  search(text: string, locale: string, limit = 6): Place[] {
    // "Kyoto, Japan" looks for Kyoto and keeps those in Japan.
    const [first = '', ...rest] = text.split(/[,，、]/).map(fold);
    if (first.length < (/\p{Script=Han}/u.test(first) ? 1 : 2)) return [];
    const within = rest.filter(Boolean);
    const inside = (city: City) =>
      within.every((part) =>
        [
          city.region.toLowerCase(),
          city.country.toLowerCase(),
          ...['en', locale].map((l) => fold(countryName(city.country, l))),
        ].some((name) => name.startsWith(part)),
      );
    const exact: City[] = [];
    const begins: City[] = [];
    const contains: City[] = [];
    for (const city of this.cities) {
      const fit = city.keys.reduce(
        (best, key) =>
          key === first
            ? 3
            : key.startsWith(first)
              ? Math.max(best, 2)
              : key.includes(` ${first}`) || key.includes(`-${first}`)
                ? Math.max(best, 1)
                : best,
        0,
      );
      if (!fit || !inside(city)) continue;
      (fit === 3 ? exact : fit === 2 ? begins : contains).push(city);
      if (exact.length + begins.length > 60) break;
    }
    const countries = within.length ? [] : this.countries(first, locale);
    // The largest exact match goes first. A tiny namesake elsewhere does not beat a famous city.
    const cities = [...exact.slice(0, 2), ...begins, ...exact.slice(2), ...contains];
    return [...countries, ...cities.map((city) => this.place(city, locale))].slice(0, limit);
  }

  /** People also travel to a whole country. Its largest city stands in for its time and position. */
  private countries(text: string, locale: string): Place[] {
    const found: Place[] = [];
    for (const country of Object.keys(this.currencies)) {
      const name = countryName(country, locale);
      const match = [name, countryName(country, 'en')].some((one) => {
        const key = fold(one);
        return (
          key === text ||
          (text.length > 2 && key.startsWith(text)) ||
          (locale.startsWith('zh') && one === text)
        );
      });
      const city = match && this.cities.find((one) => one.country === country);
      if (city) found.push({ ...this.place(city, locale), name, detail: undefined });
    }
    return found.slice(0, 2);
  }

  /** The closest city. It tells the time zone and the money of a point on a map. */
  nearest(latitude: number, longitude: number, locale: string): Place | undefined {
    const narrow = Math.cos((latitude * Math.PI) / 180);
    let best: City | undefined;
    let least = Infinity;
    for (const city of this.cities) {
      const north = city.latitude - latitude;
      let east = Math.abs(city.longitude - longitude);
      if (east > 180) east = 360 - east;
      const away = north ** 2 + (east * narrow) ** 2;
      if (away < least) [best, least] = [city, away];
    }
    return best && this.place(best, locale);
  }

  /**
   * What people would call the city of a point. The list also holds the districts of large cities, and
   * someone who was in Mitte says Berlin.
   */
  around(latitude: number, longitude: number, locale: string): Place | undefined {
    const from = { latitude, longitude };
    const known = this.cities.slice(0, famous).find((city) => distance(from, city) < reach);
    return known ? this.place(known, locale) : this.nearest(latitude, longitude, locale);
  }
}
/** This many of the largest cities have over a million people. */
const famous = 500;
/** How far such a city goes from its middle, in kilometers. */
const reach = 10;

const regionNames = new Map<string, Intl.DisplayNames>();
export function countryName(code: string, locale: string) {
  let names = regionNames.get(locale);
  if (!names) {
    names = new Intl.DisplayNames([locale], { type: 'region' });
    regionNames.set(locale, names);
  }
  return names.of(code) ?? code;
}

let loading: Promise<Cities> | undefined;
/** Downloads the list once, when someone first needs it. The browser keeps it for later. */
export const loadCities = () =>
  (loading ??= fetch(address)
    .then((response) => {
      if (!response.ok) throw Error('cities_unavailable');
      return response.text();
    })
    .then((text) => new Cities(text))
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));
