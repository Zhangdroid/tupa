// Builds the offline aviation reference data in src/aviation/.
//
//   pnpm --filter @tupa/core data:aviation
//
// Sources and licenses are listed in src/aviation/SOURCES.md. The script
// downloads everything into a temporary directory, so a run is reproducible
// from the network alone.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = join(import.meta.dirname, '../src/aviation');
const USER_AGENT = 'TupaDataBuild/1.0 (build script)';

const OURAIRPORTS = 'https://davidmegginson.github.io/ourairports-data/airports.csv';
const MWGG = 'https://raw.githubusercontent.com/mwgg/Airports/master/airports.json';
const WIKIDATA = 'https://query.wikidata.org/sparql';

/** An airport with no time zone of its own borrows the zone of its nearest neighbor this close… */
const NEIGHBOR_KM = 150;
/** …or, failing that, the zone every neighbor this close agrees on. */
const REGION_KM = 400;

type Locale = 'en' | 'zh-Hans' | 'zh-Hant' | 'ja' | 'ko' | 'fr' | 'de' | 'es';

/** Wikidata language codes to try, in order, for each locale. */
const LABEL_LANGUAGES: Record<Locale, string[]> = {
  en: ['en', 'mul'],
  'zh-Hans': ['zh-hans', 'zh-cn', 'zh-sg', 'zh'],
  'zh-Hant': ['zh-hant', 'zh-tw', 'zh-hk', 'zh'],
  ja: ['ja'],
  ko: ['ko'],
  fr: ['fr'],
  de: ['de'],
  es: ['es'],
};

async function download(
  url: string,
  path: string,
  headers: Record<string, string> = {},
): Promise<string> {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers } });
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  const text = await response.text();
  await writeFile(path, text);
  return text;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function records(text: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows.map((row) => Object.fromEntries(header.map((key, i) => [key, row[i] ?? ''])));
}

function isTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

// ---------------------------------------------------------------- airlines

async function sparql(query: string, path: string): Promise<Record<string, string>[]> {
  const url = `${WIKIDATA}?${new URLSearchParams({ query })}`;
  return records(await download(url, path, { Accept: 'text/csv' }));
}

const qid = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);

async function buildAirlines(dir: string) {
  // Truthy-or-normal IATA statements, without the ones whose use has ended.
  const base = await sparql(
    `SELECT ?item ?iata ?icao ?sitelinks ?ended ?dissolved ?closed WHERE {
      ?item p:P229 ?statement .
      ?statement ps:P229 ?iata .
      FILTER NOT EXISTS { ?statement wikibase:rank wikibase:DeprecatedRank }
      OPTIONAL { ?statement pq:P582 ?ended }
      OPTIONAL { ?item wdt:P230 ?icao }
      OPTIONAL { ?item wdt:P576 ?dissolved }
      OPTIONAL { ?item wdt:P3999 ?closed }
      OPTIONAL { ?item wikibase:sitelinks ?sitelinks }
    }`,
    join(dir, 'airlines.csv'),
  );
  const wanted = Object.values(LABEL_LANGUAGES)
    .flat()
    .map((lang) => `"${lang}"`)
    .join(',');
  const labelRows = await sparql(
    `SELECT ?item ?lang ?label WHERE {
      ?item wdt:P229 ?iata .
      ?item rdfs:label ?label .
      BIND(LANG(?label) AS ?lang)
      FILTER(?lang IN (${wanted}))
    }`,
    join(dir, 'airline-labels.csv'),
  );

  const labels = new Map<string, Map<string, string>>();
  for (const row of labelRows) {
    const id = qid(row.item ?? '');
    const byLang = labels.get(id) ?? new Map<string, string>();
    byLang.set(row.lang ?? '', (row.label ?? '').trim());
    labels.set(id, byLang);
  }

  type Item = {
    id: string;
    iata: Set<string>;
    icao: Set<string>;
    sitelinks: number;
    gone: boolean;
  };
  const items = new Map<string, Item>();
  for (const row of base) {
    const id = qid(row.item ?? '');
    const item = items.get(id) ?? {
      id,
      iata: new Set<string>(),
      icao: new Set<string>(),
      sitelinks: 0,
      gone: false,
    };
    items.set(id, item);
    const iata = (row.iata ?? '').trim().toUpperCase();
    if (/^[A-Z0-9]{2}$/.test(iata) && /[A-Z]/.test(iata) && !row.ended) item.iata.add(iata);
    const icao = (row.icao ?? '').trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(icao)) item.icao.add(icao);
    item.sitelinks = Math.max(item.sitelinks, Number(row.sitelinks) || 0);
    if (row.dissolved || row.closed) item.gone = true;
  }

  const pick = (byLang: Map<string, string> | undefined, langs: string[]) => {
    for (const lang of langs) {
      const label = byLang?.get(lang);
      if (label) return label;
    }
    return undefined;
  };

  type Candidate = {
    iata: string;
    icao: string;
    name: string;
    names: Partial<Record<Locale, string>>;
    sitelinks: number;
  };
  const byCode = new Map<string, Candidate[]>();
  let defunct = 0;
  for (const item of items.values()) {
    if (item.gone) {
      defunct++;
      continue;
    }
    const byLang = labels.get(item.id);
    const name = pick(byLang, LABEL_LANGUAGES.en);
    if (!name) continue;
    const names: Partial<Record<Locale, string>> = {};
    for (const locale of Object.keys(LABEL_LANGUAGES) as Locale[]) {
      if (locale === 'en') continue;
      const label = pick(byLang, LABEL_LANGUAGES[locale]);
      if (label && label !== name) names[locale] = label;
    }
    const icao = [...item.icao].sort()[0] ?? '';
    for (const iata of item.iata) {
      const list = byCode.get(iata) ?? [];
      list.push({ iata, icao, name, names, sitelinks: item.sitelinks });
      byCode.set(iata, list);
    }
  }

  // IATA reuses codes. Keep the most notable live airline for each one.
  const notability = (a: Candidate, b: Candidate) =>
    b.sitelinks - a.sitelinks || Number(Boolean(b.icao)) - Number(Boolean(a.icao));
  let shadowed = 0;
  const airlines: Candidate[] = [];
  for (const list of byCode.values()) {
    list.sort(notability);
    shadowed += list.length - 1;
    airlines.push(list[0] as Candidate);
  }
  // Most notable first, so ties in search keep a sensible order.
  airlines.sort((a, b) => notability(a, b) || a.iata.localeCompare(b.iata));

  const rows = airlines.map((a) =>
    Object.keys(a.names).length > 0 ? [a.iata, a.icao, a.name, a.names] : [a.iata, a.icao, a.name],
  );
  return { rows, stats: { airlines: rows.length, defunct, shadowed } };
}

// ---------------------------------------------------------------- airports

type Mwgg = Record<
  string,
  { icao: string; iata: string; country: string; lat: number; lon: number; tz: string }
>;

const SIZE: Record<string, number> = { large_airport: 0, medium_airport: 1, small_airport: 2 };

async function buildAirports(dir: string) {
  const ourairports = records(await download(OURAIRPORTS, join(dir, 'airports.csv')));
  const mwgg = JSON.parse(await download(MWGG, join(dir, 'mwgg.json'))) as Mwgg;
  const zoned = Object.values(mwgg).filter((a) => isTimeZone(a.tz));
  const byIcao = new Map(zoned.map((a) => [a.icao, a]));
  const byIata = new Map(zoned.filter((a) => a.iata).map((a) => [a.iata, a]));
  const countryZones = new Map<string, Set<string>>();
  for (const a of zoned) {
    const set = countryZones.get(a.country) ?? new Set<string>();
    set.add(a.tz);
    countryZones.set(a.country, set);
  }

  const stats = { airports: 0, byIcao: 0, byIata: 0, byNeighbor: 0, dropped: [] as string[] };
  const zones: string[] = [];
  const zoneIndex = new Map<string, number>();
  const rows: (string | number)[][] = [];

  for (const r of ourairports) {
    const size = SIZE[r.type ?? ''];
    const iata = (r.iata_code ?? '').trim().toUpperCase();
    if (size === undefined || r.scheduled_service !== 'yes' || !/^[A-Z]{3}$/.test(iata)) continue;
    const lat = Number(r.latitude_deg);
    const lng = Number(r.longitude_deg);
    const icao = [r.icao_code, r.gps_code, r.ident]
      .map((code) => (code ?? '').trim().toUpperCase())
      .find((code) => /^[A-Z]{4}$/.test(code));

    let tz = icao ? byIcao.get(icao)?.tz : undefined;
    if (tz) stats.byIcao++;
    if (!tz) {
      const match = byIata.get(iata);
      if (match && km(lat, lng, match.lat, match.lon) < 50) {
        tz = match.tz;
        stats.byIata++;
      }
    }
    if (!tz) {
      const near = zoned
        .filter((a) => a.country === r.iso_country)
        .map((a) => ({ tz: a.tz, d: km(lat, lng, a.lat, a.lon) }))
        .filter((a) => a.d < REGION_KM)
        .sort((a, b) => a.d - b.d);
      const regional = new Set(near.map((a) => a.tz));
      const national = countryZones.get(r.iso_country ?? '');
      if (near[0] && near[0].d < NEIGHBOR_KM) tz = near[0].tz;
      else if (national?.size === 1) tz = [...national][0];
      else if (regional.size === 1) tz = [...regional][0];
      if (tz) stats.byNeighbor++;
    }
    if (!tz) {
      stats.dropped.push(`${iata} ${r.name} (${r.iso_country})`);
      continue;
    }

    let zone = zoneIndex.get(tz);
    if (zone === undefined) {
      zone = zones.length;
      zones.push(tz);
      zoneIndex.set(tz, zone);
    }

    // "Paris (Roissy-en-France, Val-d'Oise)" shows as Paris; the rest is searchable.
    const municipality = (r.municipality ?? '').trim();
    const city = municipality.replace(/\s*\(.*\)\s*$/, '').trim();
    const aside = municipality.slice(city.length).replace(/[()]/g, '').trim();
    const keywords = [aside, r.keywords ?? '']
      .flatMap((k) => k.split(/[,;]/))
      .map((k) => k.trim())
      .filter((k) => k && k.toUpperCase() !== iata && k.toUpperCase() !== icao);

    const row: (string | number)[] = [
      iata,
      icao ?? '',
      (r.name ?? '').trim(),
      city,
      (r.iso_country ?? '').trim(),
      round(lat),
      round(lng),
      zone,
      size,
    ];
    if (keywords.length > 0) row.push([...new Set(keywords)].join('|'));
    rows.push(row);
    stats.airports++;
  }

  // Large airports first, so search ties favor them.
  rows.sort(
    (a, b) => (a[8] as number) - (b[8] as number) || String(a[0]).localeCompare(String(b[0])),
  );
  return { data: { zones, rows }, stats };
}

// ---------------------------------------------------------------- main

const dir = await mkdtemp(join(tmpdir(), 'tupa-aviation-'));
try {
  const [airlines, airports] = await Promise.all([buildAirlines(dir), buildAirports(dir)]);

  const airlinesJson = `[\n${airlines.rows.map((row) => JSON.stringify(row)).join(',\n')}\n]\n`;
  const airportsJson =
    `{"zones":${JSON.stringify(airports.data.zones)},"rows":[\n` +
    `${airports.data.rows.map((row) => JSON.stringify(row)).join(',\n')}\n]}\n`;
  await writeFile(join(OUT, 'airlines.json'), airlinesJson);
  await writeFile(join(OUT, 'airports.json'), airportsJson);

  // Sanity: everything we wrote parses back.
  JSON.parse(await readFile(join(OUT, 'airlines.json'), 'utf8'));
  JSON.parse(await readFile(join(OUT, 'airports.json'), 'utf8'));

  console.log(
    'airlines',
    airlines.stats,
    `${(Buffer.byteLength(airlinesJson) / 1024).toFixed(0)} KB`,
  );
  console.log(
    'airports',
    { ...airports.stats, dropped: airports.stats.dropped.length },
    `${(Buffer.byteLength(airportsJson) / 1024).toFixed(0)} KB`,
  );
  if (airports.stats.dropped.length > 0) {
    console.log(`dropped for lack of a time zone:\n  ${airports.stats.dropped.join('\n  ')}`);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
