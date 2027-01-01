import address from '../../../../shared/cities/cities.txt?url&no-inline';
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
  /** In the order of `languages`, empty where the file has none. */
  names: string[];
  /** What is compared with typed text. */
  keys: string[];
  /** The same in other languages. Colonia is Köln, but there are towns of that name too. */
  others: string[];
}

/** The languages in the last column of the file. */
const languages = ['de', 'fr', 'es', 'ja', 'ko', 'zh-Hant'];
const nameIn = (city: City, locale: string) =>
  (locale === 'zh-Hans' ? city.chinese[0] : city.names[languages.indexOf(locale)]) || city.name;

/** Without accents. The marks in Japanese stay, because パリ is Paris and バリ is Bali. */
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/(?![\u3099\u309a])\p{M}/gu, '')
    .replace(/[’']/g, '')
    .toLowerCase()
    .trim();

/** So many rows from the top are large cities and places that people travel to. */
const WELL_KNOWN = 2500;

export class Cities {
  private readonly cities: City[];
  private readonly currencies: Record<string, string>;
  private readonly famous: City[];
  /** From south to north, so that the closest one is found without looking at all of them. */
  private north: City[] | undefined;

  /** `text` is the file written by `cities.py`, largest city first. */
  constructor(text: string) {
    const [head, ...rows] = text.trimEnd().split('\n') as [string, ...string[]];
    const { zones, currencies } = JSON.parse(head) as {
      zones: string[];
      currencies: Record<string, string>;
    };
    this.currencies = currencies;
    this.cities = rows.map((row) => {
      const [name, country, region, latitude, longitude, zone, local, other] = row.split('\t') as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string?,
      ];
      const chinese = local ? local.split('/') : [];
      const names = other?.split('/') ?? [];
      return {
        name,
        chinese,
        names,
        country,
        region,
        latitude: Number(latitude),
        longitude: Number(longitude),
        timeZone: zones[Number(zone)]!,
        keys: [name, ...chinese].map(fold),
        others: names.filter(Boolean).map(fold),
      };
    });
    this.famous = this.cities.slice(0, famous);
  }

  private place(city: City, locale: string): Place {
    const country = countryName(city.country, locale);
    return {
      name: nameIn(city, locale),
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
    const fits = (one: City) =>
      (!country || one.country === country) && (!timeZone || one.timeZone === timeZone);
    const city =
      this.cities.find((one) => one.keys.includes(first) && fits(one)) ??
      this.cities.find((one) => one.others.includes(first) && fits(one));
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
      const near = city.others.some((key) => key.startsWith(first));
      // What the city is called in the language of the reader is as good as its own name.
      const isOwn = near && fold(nameIn(city, locale)) === first;
      const fit = city.keys.reduce(
        (best, key) =>
          key === first
            ? 3
            : key.startsWith(first)
              ? Math.max(best, 2)
              : key.includes(` ${first}`) || key.includes(`-${first}`)
                ? Math.max(best, 1)
                : best,
        isOwn ? 3 : near ? 2 : 0,
      );
      if (!fit || !inside(city)) continue;
      (fit === 3 ? exact : fit === 2 ? begins : contains).push(city);
      if (exact.length + begins.length > 60) break;
    }
    const countries = within.length ? [] : this.countries(first, locale);
    // The largest exact match goes first. A tiny namesake elsewhere does not beat a famous city.
    const cities = [...exact.slice(0, 2), ...begins, ...exact.slice(2), ...contains];
    const places = cities.map((city) => this.place(city, locale));
    // Whoever writes Faro means the town and not the Faroe Islands, which only begin like it.
    const isTown =
      exact[0] && this.cities.indexOf(exact[0]) < WELL_KNOWN && !this.isCountry(first, locale);
    const best = isTown ? places.splice(0, 1) : [];
    return [...best, ...countries, ...places].slice(0, limit);
  }

  private isCountry(text: string, locale: string) {
    return Object.keys(this.currencies).some((code) =>
      [locale, 'en'].some((one) => fold(countryName(code, one)) === text),
    );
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
    const all = (this.north ??= [...this.cities].sort((a, b) => a.latitude - b.latitude));
    let [low, high] = [0, all.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (all[middle]!.latitude < latitude) low = middle + 1;
      else high = middle;
    }
    // Outward in both directions, until even a city right to the south or north is farther away.
    let [south, up] = [low - 1, low];
    for (;;) {
      const below = south >= 0 ? latitude - all[south]!.latitude : Infinity;
      const above = up < all.length ? all[up]!.latitude - latitude : Infinity;
      const north = Math.min(below, above);
      if (north === Infinity || north ** 2 > least) break;
      const city = all[below <= above ? south-- : up++]!;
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
    const known = this.famous.find(
      (city) => Math.abs(city.latitude - latitude) < 0.1 && distance(from, city) < reach,
    );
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
