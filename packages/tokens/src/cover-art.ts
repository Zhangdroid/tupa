import { sceneLight, type SceneLight, type SceneName } from './scene';
import type { SkyName } from './sky';

/**
 * Cover art: a trip's place drawn as layered land under a sky, with the
 * place's code set large behind the far range. These are its colors, per
 * scene, sky and season, for light and dark appearance. The land and sky
 * come from the scene's own light; this adds the atmosphere (haze, warm
 * low sun), the season's accents and the lettering.
 */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export const seasonNames: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export type CoverScheme = 'light' | 'dark';

export type CoverPalette = {
  /** The scene's own light: land, lit faces, water, snow, windows and details. */
  readonly scene: SceneLight;
  /** The sky's gradient, top to bottom, with offsets 0–1. */
  readonly sky: SceneLight['gradient'];
  /** The bottom of the sky, where the land meets it. */
  readonly horizon: string;
  /** Air between the layers: far land fades into it. */
  readonly haze: string;
  /** The nearest land, darker than any layer behind it. */
  readonly near: string;
  readonly sun: string;
  /** The sun when it is low, and the light it throws on faces turned to it. */
  readonly warm: string;
  readonly halo: string;
  readonly haloOpacity: number;
  /** Cuts the crescent out of the moon: the sky behind it. */
  readonly moonShade: string;
  readonly star: string;
  /** 0 hides the stars. */
  readonly starOpacity: number;
  readonly cloud: string;
  readonly cloudOpacity: number;
  /** Low to high: the green band and the violet top. */
  readonly aurora: readonly [string, string, string];
  readonly glint: string;
  readonly glintOpacity: number;
  /** Falling leaves or petals; snowflakes in winter. */
  readonly leaves: readonly string[];
  /** Tree crowns in the near layer. */
  readonly canopy: string;
  /** Crop stripes on fields. */
  readonly field: string;
  /** Pines on the foothills: gold larches in autumn. */
  readonly larch: string;
  /** Surf, sails and white walls. */
  readonly foam: string;
  /** Mixed in to deepen a color: camels, shade under eaves. */
  readonly ink: string;
  readonly lakeTop: string;
  readonly lakeBottom: string;
  readonly seaTop: string;
  readonly seaBottom: string;
  readonly sail: string;
  readonly gull: string;
  readonly tower: string;
  readonly stripe: string;
  readonly roof: string;
  readonly wall: string;
  /** The lettering behind the far land: on wide covers and on square ones. */
  readonly letter: string;
  readonly letterSquare: string;
  readonly letterOpacity: number;
  /** The mist that rises over the lettering's foot. */
  readonly letterFadeOpacity: number;
  /** Laid over the whole cover in dark appearance, so it sits quieter beside dark UI. */
  readonly veil: string;
  readonly veilOpacity: number;
};

const SEASONS: Readonly<
  Record<Season, { leaves: readonly string[]; canopy: string; field: string }>
> = {
  spring: { leaves: ['#F4B6C8', '#FADDE6', '#E98FAA'], canopy: '#E59BB3', field: '#8DBF5A' },
  summer: { leaves: ['#7FBF5A', '#4F8D4C'], canopy: '#4F8D4C', field: '#D6B85A' },
  autumn: { leaves: ['#D8432A', '#E9A23B', '#C2301F'], canopy: '#C9532F', field: '#C9A04A' },
  winter: { leaves: ['#FFFFFF'], canopy: '#9FB0C8', field: '#C9D2DE' },
};

const WHITE = '#FFFFFF';
const BLACK = '#000000';
const LOW_SUN = '#FF9A62';
const MOONLIGHT = '#C9D6FF';
const NIGHT_GLINT = '#DDE6FF';
const LARCH = '#C9A040';
const STRIPE = '#C8553D';
const ROOF = '#C8653D';
const AURORA = ['#5BF0B0', '#47D6A6', '#7B8CFF'] as const;
const VEIL = '#05060C';

function channels(hex: string): readonly [number, number, number] {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `a` moved toward `b` by `t`, 0–1. Both `#RRGGBB`. */
export function mixColor(a: string, b: string, t: number): string {
  const from = channels(a);
  const to = channels(b);
  return `#${from
    .map((v, i) => {
      const c = Math.max(0, Math.min(255, Math.round(v + ((to[i] ?? v) - v) * t)));
      return c.toString(16).padStart(2, '0');
    })
    .join('')
    .toUpperCase()}`;
}

/** An `rgba()` color as `#RRGGBB` and its alpha; `#RRGGBB` as itself at 1. */
function split(color: string): readonly [string, number] {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(color);
  if (m === null) return [color, 1];
  const hex = [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  return [`#${hex.toUpperCase()}`, m[4] === undefined ? 1 : Number(m[4])];
}

function resolve(scene: SceneName, sky: SkyName, season: Season, scheme: CoverScheme) {
  const light = sceneLight(scene, sky);
  const g = light.gradient;
  const horizon = g[g.length - 1]?.[0] ?? light.mist;
  const haze = mixColor(light.mist, horizon, 0.5);
  const near = mixColor(light.detail, BLACK, 0.12);
  const low = sky === 'dawn' || sky === 'dusk';
  const night = sky === 'night';
  const warm = low
    ? mixColor(light.sun.color, LOW_SUN, sky === 'dusk' ? 0.45 : 0.25)
    : light.sun.color;
  const [halo, haloAlpha] = split(light.sun.glow);
  const upper = g[1]?.[0] ?? horizon;
  const s = SEASONS[season];
  const palette: CoverPalette = {
    scene: light,
    sky: g,
    horizon,
    haze,
    near,
    sun: low ? mixColor(light.sun.color, warm, 0.4) : light.sun.color,
    warm,
    halo,
    haloOpacity: Math.min(1, haloAlpha * 1.7),
    moonShade: upper,
    star: WHITE,
    starOpacity: light.stars > 0.1 ? 0.35 + light.stars * 0.5 : 0,
    cloud: low ? mixColor(horizon, warm, 0.45) : WHITE,
    cloudOpacity: night ? 0 : low ? 0.55 : 0.5,
    aurora: AURORA,
    glint: night ? NIGHT_GLINT : light.glint,
    glintOpacity: night ? 0.5 : 0.75,
    leaves: s.leaves,
    canopy: s.canopy,
    field: s.field,
    larch: season === 'autumn' ? LARCH : near,
    foam: WHITE,
    ink: BLACK,
    lakeTop: mixColor(horizon, light.water, 0.35),
    lakeBottom: mixColor(light.water, BLACK, 0.25),
    seaTop: mixColor(light.water, horizon, 0.5),
    seaBottom: mixColor(light.water, BLACK, 0.2),
    sail: low || night ? mixColor(mixColor(haze, near, 0.38), warm, 0.15) : WHITE,
    gull: night ? MOONLIGHT : mixColor(haze, near, 0.58),
    tower: mixColor(WHITE, haze, 0.1),
    stripe: STRIPE,
    roof: ROOF,
    wall: mixColor(WHITE, haze, 0.25),
    letter: night ? mixColor(upper, MOONLIGHT, 0.5) : mixColor(haze, light.land[1], 0.62),
    letterSquare: night
      ? mixColor(upper, MOONLIGHT, 0.7)
      : mixColor(light.land[1], light.land[2], 0.3),
    letterOpacity: night ? 0.9 : 1,
    letterFadeOpacity: night ? 0.35 : 0.6,
    veil: VEIL,
    veilOpacity: scheme === 'dark' && !night ? 0.14 : 0,
  };
  return palette;
}

const cache = new Map<string, CoverPalette>();

/** The colors of a cover. The same object for the same inputs, so it can key memos. */
export function coverPalette(
  scene: SceneName,
  sky: SkyName,
  season: Season,
  scheme: CoverScheme,
): CoverPalette {
  const key = `${scene}:${sky}:${season}:${scheme}`;
  let palette = cache.get(key);
  if (palette === undefined) {
    palette = resolve(scene, sky, season, scheme);
    cache.set(key, palette);
  }
  return palette;
}
