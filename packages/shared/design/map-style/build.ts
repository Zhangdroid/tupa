// Writes the look of our maps. The web and the iPhone app read the same files.
//   node packages/shared/design/map-style/build.ts          write the files
//   node packages/shared/design/map-style/build.ts --check  fail if a committed file is out of date
//
// The tiles are vectors in the OpenMapTiles schema, so a map takes our colors and every size stays
// sharp. They come from OpenFreeMap, which needs no key. Another host of the same schema works too:
// change `TILES` and `FONTS`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const TILES = 'https://tiles.openfreemap.org/planet';
const FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/** Paper by day and a quiet night. Roads are light, water and parks are calm, labels are few. */
const looks = {
  light: {
    land: '#f5f0e5',
    town: '#efe8da',
    green: '#e6ead6',
    park: '#d9e4c8',
    sand: '#f4e9d2',
    ice: '#fbfaf6',
    water: '#bcd9da',
    building: '#e8dfce',
    minor: '#fffdf8',
    major: '#fffdf8',
    motorway: '#f8d9ac',
    casing: '#e2d6c1',
    motorwayCasing: '#e8bf86',
    rail: '#d8ccb8',
    border: '#b9ab95',
    label: '#4c4a40',
    quiet: '#7c7565',
    waterLabel: '#457d82',
    halo: '#f8f4ebe6',
  },
  dark: {
    land: '#1a211f',
    town: '#1f2725',
    green: '#1c2a24',
    park: '#20332a',
    sand: '#262820',
    ice: '#2b3331',
    water: '#0f2f38',
    building: '#27302d',
    minor: '#2c3633',
    major: '#38433f',
    motorway: '#6a5133',
    casing: '#151b19',
    motorwayCasing: '#151b19',
    rail: '#33403b',
    border: '#5b6863',
    label: '#d5d9d2',
    quiet: '#9aa59f',
    waterLabel: '#6fa9b3',
    halo: '#161c1ae6',
  },
};

const zoom = (...stops: number[]) => ['interpolate', ['linear'], ['zoom'], ...stops];
const either = (key: string, ...values: string[]) => ['match', ['get', key], values, true, false];
const round = { 'line-cap': 'round', 'line-join': 'round' };
/** An app puts the name in the language of the person before this one. */
const name = ['coalesce', ['get', 'name:latin'], ['get', 'name']];

const style = (scheme: keyof typeof looks) => {
  const look = looks[scheme];
  const area = (id: string, layer: string, color: string, filter?: unknown, rest = {}) => ({
    id,
    type: 'fill',
    source: 'map',
    'source-layer': layer,
    ...(filter ? { filter } : {}),
    paint: { 'fill-color': color, 'fill-antialias': true },
    ...rest,
  });
  const road = (id: string, classes: string[], color: string, width: unknown, minzoom: number) => ({
    id,
    type: 'line',
    source: 'map',
    'source-layer': 'transportation',
    minzoom,
    filter: ['all', either('class', ...classes), ['!=', ['get', 'brunnel'], 'tunnel']],
    layout: round,
    paint: { 'line-color': color, 'line-width': width },
  });
  const label = (id: string, filter: unknown, color: string, size: unknown, rest: object = {}) => {
    const { layout, ...others } = { layout: {}, ...rest };
    return {
      id,
      type: 'symbol',
      source: 'map',
      'source-layer': 'place',
      filter,
      layout: {
        'text-field': name,
        'text-font': ['Noto Sans Regular'],
        'text-size': size,
        'text-max-width': 8,
        'text-padding': 12,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
        ...layout,
      },
      paint: { 'text-color': color, 'text-halo-color': look.halo, 'text-halo-width': 1.5 },
      ...others,
    };
  };
  const large = ['trunk', 'primary'];
  const middle = ['secondary', 'tertiary'];
  const small = ['minor', 'service'];
  const cities = zoom(3, 11, 8, 14, 12, 18);
  return {
    version: 8,
    name: `Tupa ${scheme}`,
    glyphs: FONTS,
    sources: { map: { type: 'vector', url: TILES } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': look.land } },
      area('green', 'landcover', look.green, either('class', 'wood', 'grass', 'farmland')),
      area('ice', 'landcover', look.ice, either('class', 'ice')),
      area('sand', 'landcover', look.sand, either('class', 'sand')),
      area('town', 'landuse', look.town, either('class', 'residential', 'suburb', 'quarter')),
      area('park', 'park', look.park),
      area('garden', 'landcover', look.park, either('subclass', 'park', 'garden', 'golf_course')),
      area('water', 'water', look.water, ['!=', ['get', 'brunnel'], 'tunnel']),
      {
        id: 'river',
        type: 'line',
        source: 'map',
        'source-layer': 'waterway',
        minzoom: 8,
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        layout: round,
        paint: { 'line-color': look.water, 'line-width': zoom(8, 0.6, 13, 1.4, 18, 8) },
      },
      area('airport', 'aeroway', look.casing, undefined, { minzoom: 10 }),
      area('building', 'building', look.building, undefined, { minzoom: 14 }),
      road('path', ['path', 'track'], look.casing, zoom(14, 0.6, 18, 2), 15),
      road('rail', ['rail', 'transit'], look.rail, zoom(10, 0.5, 16, 1.4), 11),
      road('small-edge', small, look.casing, zoom(14, 2.2, 18, 11), 14),
      road('middle-edge', middle, look.casing, zoom(11, 1.6, 14, 4.4, 18, 16), 11),
      road('large-edge', large, look.casing, zoom(8, 1.4, 14, 6, 18, 20), 8),
      road('motorway-edge', ['motorway'], look.motorwayCasing, zoom(6, 1.4, 13, 4, 18, 22), 6),
      road('small', small, look.minor, zoom(12, 0.6, 14, 1.4, 18, 9), 12),
      road('middle', middle, look.major, zoom(9, 0.6, 14, 3.2, 18, 14), 9),
      road('large', large, look.major, zoom(6, 0.5, 14, 4.6, 18, 18), 6),
      road('motorway', ['motorway'], look.motorway, zoom(5, 0.6, 13, 2.6, 18, 19), 5),
      {
        id: 'border',
        type: 'line',
        source: 'map',
        'source-layer': 'boundary',
        filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        layout: round,
        paint: { 'line-color': look.border, 'line-width': zoom(2, 0.6, 10, 1.6) },
      },
      label('sea', either('class', 'ocean', 'sea', 'bay'), look.waterLabel, zoom(2, 11, 10, 14), {
        'source-layer': 'water_name',
        layout: { 'text-font': ['Noto Sans Italic'], 'text-max-width': 6 },
      }),
      label(
        'part',
        either('class', 'suburb', 'neighbourhood', 'quarter'),
        look.quiet,
        zoom(12, 11, 16, 14),
        {
          minzoom: 12.5,
          layout: { 'text-padding': 26 },
        },
      ),
      label('place', either('class', 'town', 'village'), look.quiet, zoom(8, 11, 13, 15), {
        minzoom: 9.5,
      }),
      label('city', either('class', 'city'), look.label, cities, { maxzoom: 14 }),
      label('country', either('class', 'country'), look.quiet, zoom(2, 10, 5, 14), {
        maxzoom: 6,
        layout: { 'text-font': ['Noto Sans Bold'] },
      }),
    ],
  };
};

const folder = new URL('generated/', import.meta.url);
await mkdir(folder, { recursive: true });
for (const scheme of ['light', 'dark'] as const) {
  const file = new URL(`${scheme}.json`, folder);
  const text = `${JSON.stringify(style(scheme))}\n`;
  if (!process.argv.includes('--check')) await writeFile(file, text);
  else if ((await readFile(file, 'utf8')) !== text) throw Error(`${file.pathname} is out of date.`);
}
