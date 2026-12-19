import type { ColorScheme } from './color';

/**
 * The trip map's own cartography: a calm, low-detail base drawn from
 * OpenFreeMap's vector tiles in the app's paper colors, so the trip's pins and
 * route are what stands out. Cream land and soft sky water by day; the blue
 * black of night paper after dark.
 */

/** The colors of the base map, from the ground up. */
export type MapPalette = {
  readonly land: string;
  /** Woods and grass, barely darker than the land. */
  readonly green: string;
  /** Parks and reserves. */
  readonly park: string;
  readonly ice: string;
  readonly sand: string;
  /** Built-up areas, a breath away from the land. */
  readonly urban: string;
  readonly water: string;
  /** Rivers and streams. */
  readonly waterway: string;
  readonly building: string;
  readonly buildingEdge: string;
  readonly aeroway: string;
  readonly road: {
    readonly motorway: string;
    readonly major: string;
    readonly minor: string;
    readonly path: string;
    /** The thin edge drawn under the larger roads. */
    readonly casing: string;
    readonly rail: string;
  };
  readonly boundary: {
    readonly country: string;
    readonly region: string;
  };
  readonly label: {
    readonly city: string;
    readonly town: string;
    readonly country: string;
    readonly water: string;
    /** The glow around label text, in the land's color. */
    readonly halo: string;
  };
  /** The trip's pins, small glass badges on the map. */
  readonly pin: {
    readonly fill: string;
    /** The light rim around the badge. */
    readonly rim: string;
    /** A hairline just outside the rim, so a pale badge holds its edge on pale land. */
    readonly outline: string;
    /** Shadow color as `r, g, b`. */
    readonly ink: string;
  };
  /** Drawn under the route so it lifts off roads and borders. */
  readonly routeHalo: string;
};

const light: MapPalette = {
  land: '#F6F0E6',
  green: '#F1EEE1',
  park: '#E9EBD8',
  ice: '#FBF9F5',
  sand: '#F3EADA',
  urban: '#F2EBDF',
  water: '#CFE2EE',
  waterway: '#BED6E7',
  building: '#EDE4D6',
  buildingEdge: '#E4D9C8',
  aeroway: '#EFE6D8',
  road: {
    motorway: '#EEDCC4',
    major: '#F1E4D1',
    minor: '#FCF9F3',
    path: '#E9DECD',
    casing: '#E4D6C3',
    rail: '#E2D5C3',
  },
  boundary: {
    country: '#C8B8A3',
    region: '#DDD0BE',
  },
  label: {
    city: '#5E554B',
    town: '#857A6D',
    country: '#9A8E80',
    water: '#7397B2',
    halo: 'rgba(246, 240, 230, 0.92)',
  },
  pin: {
    fill: 'rgba(255, 255, 255, 0.92)',
    rim: 'rgba(255, 255, 255, 0.98)',
    outline: 'rgba(74, 58, 40, 0.14)',
    ink: '74, 58, 40',
  },
  routeHalo: 'rgba(255, 252, 246, 0.85)',
};

const dark: MapPalette = {
  land: '#1C202C',
  green: '#1D2429',
  park: '#1E272B',
  ice: '#232836',
  sand: '#20232D',
  urban: '#1F2330',
  water: '#0D1729',
  waterway: '#122340',
  building: '#232838',
  buildingEdge: '#2A3040',
  aeroway: '#222634',
  road: {
    motorway: '#3A4054',
    major: '#30364A',
    minor: '#282D3D',
    path: '#272C3B',
    casing: '#171B26',
    rail: '#2B3040',
  },
  boundary: {
    country: '#4A5268',
    region: '#323849',
  },
  label: {
    city: '#B4BACB',
    town: '#8990A4',
    country: '#6E768C',
    water: '#4F6889',
    halo: 'rgba(28, 32, 44, 0.92)',
  },
  pin: {
    fill: 'rgba(44, 49, 66, 0.94)',
    rim: 'rgba(255, 255, 255, 0.22)',
    outline: 'rgba(0, 0, 0, 0.45)',
    ink: '0, 0, 0',
  },
  routeHalo: 'rgba(28, 32, 44, 0.7)',
};

export const mapPalette: Readonly<Record<ColorScheme, MapPalette>> = { light, dark };

/** Sizes on the map, in points, and the zoom levels detail appears at. */
export const mapMetrics = {
  /** OpenFreeMap's font stacks: our own type has no map glyphs. */
  fonts: {
    regular: ['Noto Sans Regular'],
    bold: ['Noto Sans Bold'],
    italic: ['Noto Sans Italic'],
  },
  /** Label sizes as [zoom, size] stops. */
  labelSize: {
    country: [
      [2, 10],
      [5, 13],
    ],
    city: [
      [3, 11],
      [8, 14],
      [12, 17],
    ],
    town: [
      [8, 11],
      [12, 14],
    ],
    water: [
      [2, 11],
      [6, 13],
    ],
  },
  /** Tracking of the country names, in ems: quiet small caps. */
  countryTracking: 0.12,
  labelHalo: 1.4,
  /** Road widths as [zoom, width] stops. */
  roadWidth: {
    motorway: [
      [5, 0.4],
      [10, 1],
      [13, 1.8],
      [16, 6],
      [18, 14],
    ],
    major: [
      [8, 0.3],
      [12, 0.9],
      [14, 2.2],
      [18, 10],
    ],
    minor: [
      [13, 0.6],
      [15, 2.2],
      [18, 8],
    ],
    path: [
      [15, 0.5],
      [18, 1.6],
    ],
    rail: [
      [10, 0.4],
      [16, 1.2],
    ],
  },
  /** How much wider a road's casing is than the road. */
  casing: 1.2,
  boundaryWidth: {
    country: [
      [2, 0.6],
      [6, 1],
      [10, 1.6],
    ],
    region: [
      [4, 0.4],
      [10, 1],
    ],
  },
  /** Dash of borders between regions, in line widths. */
  regionDash: [2, 2],
  /** The zoom from which each layer of detail shows. */
  minZoom: {
    urban: 4,
    waterway: 8,
    town: 10,
    road: 5,
    minorRoad: 12,
    /** Roads get a casing only once they are wide enough to need one. */
    casing: 14,
    path: 14,
    rail: 10,
    building: 14,
    aeroway: 10,
    region: 3,
  },
  /** Up to this zoom only the larger cities are named: OpenMapTiles ranks them from 1. */
  majorCitiesUntil: 7,
  majorCityRank: 4,
  /** Zoom past which country names give way to cities. */
  countryUntil: 6,
  route: {
    width: 3,
    /** The halo under the route, wider on each side. */
    halo: 7,
    /** Dashes of a flight, in line widths: dash, gap. */
    flightDash: [1.4, 1.8],
    /** Points on a great-circle arc per degree of arc it spans. */
    arcDensity: 0.5,
    /** The fewest points an arc is drawn with. */
    arcMin: 12,
    /** How far a flight's arc bows to its right, as a share of its length. */
    flightBow: 0.1,
  },
  pin: {
    /** The badge's diameter, and an emphasized stop's. */
    size: 30,
    emphasized: 36,
    glyph: 17,
    glyphEmphasized: 20,
    rim: 1.25,
    /** The accent ring around an emphasized or chosen stop. */
    ring: 2,
  },
  /** Room around the outermost stops when the map fits them. */
  fitPadding: 44,
  /** Zoom for a trip with a single place. */
  onePlaceZoom: 11,
  maxZoom: 17,
} as const;

/** Where the base map comes from: OpenFreeMap, free and without a key. */
export const mapSource = {
  tiles: 'https://tiles.openfreemap.org/planet',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
} as const;
