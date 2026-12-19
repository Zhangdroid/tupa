import { skies, skyNames, type Sky, type SkyName } from './sky';

/**
 * The kind of place a trip goes to. Each scene is a landscape in the Local
 * Light style, painted under each of the four skies so its light stays true.
 */
export type SceneName =
  | 'coast'
  | 'mountains'
  | 'city'
  | 'desert'
  | 'tropics'
  | 'snow'
  | 'countryside';

export const sceneNames: readonly SceneName[] = [
  'coast',
  'mountains',
  'city',
  'desert',
  'tropics',
  'snow',
  'countryside',
];

type Depths = readonly [far: string, middle: string, near: string];

/** Every color one scene needs under one sky. */
export type SceneLight = {
  readonly gradient: Sky['gradient'];
  readonly sun: Sky['sun'];
  /** How clearly stars show, 0–1. */
  readonly stars: number;
  /** Light on the water. */
  readonly glint: string;
  /** The body of each layer, far to near: ridges, peaks, buildings, dunes, hills. */
  readonly land: Depths;
  /** The faces of each layer turned to the sun, and fields and beaches. */
  readonly lit: Depths;
  readonly water: string;
  /** Snow on peaks, hills and crests. */
  readonly snow: string;
  /** A lit window after dark. */
  readonly window: string;
  /** How many windows are lit, 0–1: none by day, most at night. */
  readonly windows: number;
  /** The nearest silhouettes: trees, pines and palms. */
  readonly detail: string;
  /** Atmospheric horizon bloom around the sun or moon. */
  readonly horizonGlow: string;
  /** Translucent cloud ribbon tint. */
  readonly cloud: string;
  /** Valley mist settling between layers. */
  readonly mist: string;
  /** Sunlit catchlight along ridge crests. */
  readonly rim: string;
};

type Overrides = Partial<SceneLight>;

/** What every scene shares under a sky, beyond the sky itself. */
const extras: Readonly<Record<SkyName, Pick<SceneLight, 'snow' | 'window' | 'windows'>>> = {
  dawn: { snow: '#FCE9E2', window: '#FFD9A3', windows: 0 },
  day: { snow: '#F5F9FD', window: '#FFE2A8', windows: 0 },
  dusk: { snow: '#F6D3D0', window: '#FFC67A', windows: 0.75 },
  night: { snow: '#A9B6D6', window: '#FFCF7D', windows: 1 },
};

/**
 * Each scene, per sky, as changes to the sky's own colors. The coast is the
 * sky as it is. Every fill a title can sit on keeps at least 3:1 against the
 * light text on the sky (checked in theme.test.ts).
 */
const scenes: Readonly<Record<SceneName, Partial<Record<SkyName, Overrides>>>> = {
  coast: {},
  mountains: {
    dawn: {
      land: ['#85718F', '#66587F', '#463E5E'],
      lit: ['#A8828F', '#86708C', '#5E4F6E'],
    },
    day: {
      land: ['#62809E', '#4A6788', '#2F5A4A'],
      lit: ['#7792AE', '#5E7C9A', '#3F7461'],
    },
    dusk: {
      land: ['#5E3A66', '#432A58', '#291C3E'],
      lit: ['#8F5672', '#6A3F66', '#45284F'],
    },
    night: {
      lit: ['#26324F', '#1A2440', '#0F172B'],
    },
  },
  city: {
    day: {
      land: ['#647F9F', '#476285', '#29405E'],
      mist: '#BFD3E6',
    },
    dusk: {
      mist: '#C8787C',
    },
    night: {
      mist: '#2B365E',
    },
  },
  desert: {
    dawn: {
      sun: { ...skies.dawn.sun, size: 96 },
      land: ['#8A6680', '#6E5070', '#4E3A58'],
      lit: ['#B47E78', '#A86E62', '#945A4E'],
      mist: '#E6B298',
    },
    day: {
      gradient: [
        ['#2B69AB', 0],
        ['#69A2D4', 0.42],
        ['#C9D9E2', 0.78],
        ['#EFE0C2', 1],
      ],
      sun: {
        x: 0.5,
        y: 0.48,
        size: 92,
        color: '#FFF8E8',
        glow: 'rgba(255, 236, 188, 0.65)',
      },
      land: ['#9A5E40', '#8A4E32', '#74402A'],
      lit: ['#BC8250', '#B4763F', '#A86834'],
      mist: '#E8CFA8',
      horizonGlow: 'rgba(255, 236, 198, 0.55)',
    },
    dusk: {
      sun: { ...skies.dusk.sun, size: 104 },
      land: ['#6A3A5E', '#4E2A4E', '#331C3C'],
      lit: ['#AE5E5A', '#9A4E50', '#843E46'],
      mist: '#D47B6A',
    },
    night: {
      stars: 1,
      lit: ['#2A3150', '#1E2542', '#141A33'],
    },
  },
  tropics: {
    dawn: {
      water: '#8C7393',
      lit: ['#E6BFA8', '#E2B79E', '#DBAE94'],
      detail: '#3A3150',
    },
    day: {
      gradient: [
        ['#1E6AB8', 0],
        ['#4FA0DE', 0.45],
        ['#9FD3F0', 0.8],
        ['#D4EEF8', 1],
      ],
      land: ['#4A8C84', '#2F7462', '#1F5446'],
      lit: ['#EBD6AA', '#E6CB9A', '#DFC08C'],
      water: '#2A869E',
      detail: '#1B4438',
    },
    dusk: {
      water: '#84486E',
      lit: ['#D9957E', '#D08A74', '#C27C68'],
      detail: '#25173A',
    },
    night: {
      lit: ['#2A3452', '#26304C', '#212A44'],
      detail: '#04070F',
    },
  },
  snow: {
    dawn: {
      gradient: [
        ['#4A5684', 0],
        ['#A493B4', 0.5],
        ['#E9C9C6', 0.82],
        ['#F6E4DC', 1],
      ],
      land: ['#857F9F', '#6C6A8E', '#4C4A6E'],
      detail: '#34324F',
      snow: '#FCEDE8',
    },
    day: {
      gradient: [
        ['#3E78B4', 0],
        ['#7FAAD6', 0.45],
        ['#C3DAEE', 0.8],
        ['#E8F1F8', 1],
      ],
      sun: { x: 0.5, y: 0.32, size: 56, color: '#FFFFFF', glow: 'rgba(230, 240, 255, 0.7)' },
      land: ['#7491AE', '#5A7898', '#3E5A78'],
      detail: '#25405A',
      snow: '#F7FAFD',
    },
    dusk: {
      gradient: [
        ['#2A2A58', 0],
        ['#5E4A80', 0.4],
        ['#B9789A', 0.75],
        ['#EBB59E', 1],
      ],
      land: ['#73587E', '#56446E', '#3A2E52'],
      detail: '#261D3C',
      snow: '#F3D6D6',
    },
    night: {
      gradient: [
        ['#03060F', 0],
        ['#0B1530', 0.5],
        ['#1A2C55', 1],
      ],
      land: ['#2A3756', '#1E2944', '#121A30'],
      detail: '#0A1020',
      snow: '#B7C3DE',
    },
  },
  countryside: {
    dawn: {
      land: ['#84809A', '#62687A', '#454E5C'],
      lit: ['#84809A', '#767A86', '#454E5C'],
      detail: '#323A48',
    },
    day: {
      land: ['#6A9884', '#3F7A55', '#2C6040'],
      lit: ['#6A9884', '#5E9A6A', '#2C6040'],
      detail: '#1E4A32',
    },
    dusk: {
      land: ['#6A4A6C', '#4E3A5C', '#33284A'],
      lit: ['#6A4A6C', '#64486A', '#33284A'],
      detail: '#22193A',
    },
    night: {
      land: ['#141D33', '#0F1A2A', '#08101C'],
      lit: ['#141D33', '#17233A', '#08101C'],
      detail: '#04070E',
    },
  },
};

function resolve(scene: SceneName, name: SkyName): SceneLight {
  const sky = skies[name];
  const o = scenes[scene][name] ?? {};
  const land = o.land ?? sky.land;
  return {
    gradient: o.gradient ?? sky.gradient,
    sun: o.sun ?? sky.sun,
    stars: o.stars ?? sky.stars,
    glint: o.glint ?? sky.glint,
    land,
    lit: o.lit ?? land,
    water: o.water ?? sky.water,
    snow: o.snow ?? extras[name].snow,
    window: o.window ?? extras[name].window,
    windows: o.windows ?? extras[name].windows,
    detail: o.detail ?? land[2],
    horizonGlow: o.horizonGlow ?? sky.horizonGlow,
    cloud: o.cloud ?? sky.cloud,
    mist: o.mist ?? sky.mist,
    rim: o.rim ?? sky.rim,
  };
}

const lights = Object.fromEntries(
  sceneNames.map((scene) => [
    scene,
    Object.fromEntries(skyNames.map((name) => [name, resolve(scene, name)])),
  ]),
) as Readonly<Record<SceneName, Readonly<Record<SkyName, SceneLight>>>>;

/** The colors of a scene under a sky. The same object every time, so it can key memos. */
export function sceneLight(scene: SceneName, sky: SkyName): SceneLight {
  return lights[scene][sky];
}

/**
 * The large fills a title can sit on in a scene. Small lights (snow on
 * crests, windows, glints) and fills below the title, such as the beach in
 * the corner of the tropics, are left out.
 */
export function titleBackdrop(scene: SceneName, light: SceneLight): readonly string[] {
  switch (scene) {
    case 'coast':
    case 'city':
      return light.land;
    case 'mountains':
    case 'desert':
      return [...light.land, ...light.lit];
    case 'tropics':
      return [light.land[0], light.land[1], light.water, light.detail];
    case 'snow':
      return [...light.land, light.detail];
    case 'countryside':
      return [...light.land, light.lit[1], light.detail];
  }
}
