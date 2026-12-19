import { ember, heather, lake, starlight, type Scale } from './palette';

/**
 * Local Light: a trip wears the sky of its destination at the local time.
 * The sky sets the accent, the color of cast shadows and where they fall,
 * and paints the landscape at the top of a trip.
 */
export type SkyName = 'dawn' | 'day' | 'dusk' | 'night';

export const skyNames: readonly SkyName[] = ['dawn', 'day', 'dusk', 'night'];

export type Sky = {
  readonly name: SkyName;
  /** Accent scale for buttons, selection and links under this sky. */
  readonly accent: Scale;
  /** Top to bottom, each with its offset from 0 to 1. */
  readonly gradient: readonly (readonly [color: string, offset: number])[];
  readonly sun: {
    /** Position in the sky, 0–1 from the left and from the top. */
    readonly x: number;
    readonly y: number;
    /** Diameter in points. */
    readonly size: number;
    readonly color: string;
    readonly glow: string;
  };
  /** Light on the water and the dot on status chips. */
  readonly glint: string;
  /** How clearly stars show, 0–1. */
  readonly stars: number;
  /** Ridges from far to near, then the water. */
  readonly land: readonly [far: string, middle: string, near: string];
  readonly water: string;
  /** Cast shadow color as `r, g, b`, so shadows are tinted by the sky. */
  readonly shadowInk: string;
  /** Atmospheric horizon bloom around the sun or moon. */
  readonly horizonGlow: string;
  /** Translucent cloud ribbon tint. */
  readonly cloud: string;
  /** Valley mist settling between landscape layers. */
  readonly mist: string;
  /** Catchlight grazing the sunlit edge of ridges and dunes. */
  readonly rim: string;
};

export const skies: Readonly<Record<SkyName, Sky>> = {
  dawn: {
    name: 'dawn',
    accent: ember,
    gradient: [
      ['#2E3863', 0],
      ['#6E6089', 0.36],
      ['#C88E84', 0.68],
      ['#EFC1A0', 0.9],
      ['#F8DAC0', 1],
    ],
    sun: { x: 0.24, y: 0.64, size: 46, color: '#FFF4DC', glow: 'rgba(255, 208, 160, 0.42)' },
    glint: '#FFE4BE',
    stars: 0.12,
    land: ['#85718D', '#635476', '#403759'],
    water: '#B88D9A',
    shadowInk: '120, 50, 30',
    horizonGlow: 'rgba(255, 208, 162, 0.38)',
    cloud: 'rgba(255, 236, 222, 0.32)',
    mist: '#E4BDA9',
    rim: 'rgba(255, 224, 188, 0.34)',
  },
  day: {
    name: 'day',
    accent: lake,
    gradient: [
      ['#295994', 0],
      ['#4F82BD', 0.38],
      ['#8BB4DC', 0.72],
      ['#C4DCF0', 0.92],
      ['#DCEAF5', 1],
    ],
    sun: { x: 0.62, y: 0.38, size: 40, color: '#FFFDF8', glow: 'rgba(255, 252, 240, 0.42)' },
    glint: '#FFFFFF',
    stars: 0,
    land: ['#5F848C', '#396260', '#234446'],
    water: '#366E9C',
    shadowInk: '20, 50, 90',
    horizonGlow: 'rgba(232, 244, 255, 0.4)',
    cloud: 'rgba(255, 255, 255, 0.36)',
    mist: '#BED6E6',
    rim: 'rgba(240, 250, 255, 0.3)',
  },
  dusk: {
    name: 'dusk',
    accent: heather,
    gradient: [
      ['#1A163E', 0],
      ['#462D65', 0.34],
      ['#9B4A73', 0.66],
      ['#DF7D5E', 0.88],
      ['#F2AC7A', 1],
    ],
    sun: { x: 0.74, y: 0.66, size: 48, color: '#FFD99E', glow: 'rgba(255, 162, 102, 0.44)' },
    glint: '#FFC58F',
    stars: 0.32,
    land: ['#633B64', '#432854', '#26193B'],
    water: '#8C4E72',
    shadowInk: '40, 20, 60',
    horizonGlow: 'rgba(255, 156, 108, 0.38)',
    cloud: 'rgba(255, 204, 182, 0.26)',
    mist: '#C47786',
    rim: 'rgba(255, 196, 140, 0.34)',
  },
  night: {
    name: 'night',
    accent: starlight,
    gradient: [
      ['#040712', 0],
      ['#0B142E', 0.44],
      ['#15254B', 0.8],
      ['#213662', 1],
    ],
    sun: { x: 0.62, y: 0.36, size: 34, color: '#EEF3FF', glow: 'rgba(180, 204, 255, 0.28)' },
    glint: '#C9D6FF',
    stars: 1,
    land: ['#15203A', '#0D1529', '#060B18'],
    water: '#0D1833',
    shadowInk: '10, 16, 40',
    horizonGlow: 'rgba(104, 140, 224, 0.18)',
    cloud: 'rgba(168, 192, 245, 0.12)',
    mist: '#243866',
    rim: 'rgba(186, 206, 255, 0.22)',
  },
};

/** The sky at a given local hour, for a trip whose destination clock is known. */
export function skyAt(hour: number): SkyName {
  if (hour >= 6 && hour < 9) return 'dawn';
  if (hour >= 9 && hour < 16) return 'day';
  if (hour >= 16 && hour < 19) return 'dusk';
  return 'night';
}
