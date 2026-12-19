import { describe, expect, it } from 'vite-plus/test';

import {
  castShadow,
  contrastRatio,
  createTheme,
  fontFamilies,
  photoScrim,
  sceneLight,
  sceneNames,
  skies,
  skyAt,
  skyNames,
  titleBackdrop,
  typography,
  type ColorScheme,
} from './index';

const schemes: ColorScheme[] = ['light', 'dark'];

// WCAG AA: 4.5 for body text, 3 for large text and non-essential hints.
const AA = 4.5;
const AA_LARGE = 3;

describe.each(skyNames)('%s sky', (sky) => {
  describe.each(schemes)('%s theme', (scheme) => {
    const { color } = createTheme({ scheme, sky });

    it.each([
      ['primary', color.text.primary, AA],
      ['secondary', color.text.secondary, AA],
      ['tertiary', color.text.tertiary, AA_LARGE],
    ] as const)('%s text is readable on canvas, surface and fills', (_name, text, min) => {
      expect(contrastRatio(text, color.bg.canvas)).toBeGreaterThanOrEqual(min);
      expect(contrastRatio(text, color.bg.surface)).toBeGreaterThanOrEqual(min);
      expect(contrastRatio(text, color.bg.sunken)).toBeGreaterThanOrEqual(min);
    });

    it.each(['accent', 'danger', 'success', 'warning'] as const)(
      '%s role pairs are readable',
      (name) => {
        const r = color[name];
        expect(contrastRatio(r.onSolid, r.solid)).toBeGreaterThanOrEqual(AA);
        expect(contrastRatio(r.onSolid, r.solidPressed)).toBeGreaterThanOrEqual(AA);
        expect(contrastRatio(r.onSoft, r.soft)).toBeGreaterThanOrEqual(AA);
      },
    );
  });
});

describe.each(sceneNames)('%s scene', (scene) => {
  describe.each(skyNames)('under a %s sky', (sky) => {
    const light = sceneLight(scene, sky);

    it.each(schemes)('keeps the title readable in the %s theme', (scheme) => {
      const { color } = createTheme({ scheme, sky });
      for (const fill of titleBackdrop(scene, light)) {
        expect(contrastRatio(color.onSky, fill), fill).toBeGreaterThanOrEqual(AA_LARGE);
      }
    });
  });
});

/** A white pixel under black at `alpha`, as #RRGGBB. */
function whiteUnder(alpha: number): string {
  const channel = Math.round(255 * (1 - alpha))
    .toString(16)
    .padStart(2, '0');
  return `#${channel.repeat(3)}`;
}

describe('photo scrim', () => {
  it.each(schemes)('keeps the title readable on a white photo in the %s theme', (scheme) => {
    const { color } = createTheme({ scheme });
    expect(contrastRatio(color.onSky, whiteUnder(photoScrim.shade.title))).toBeGreaterThanOrEqual(
      AA_LARGE,
    );
  });

  it('only darkens toward the foot', () => {
    expect(photoScrim.shade.foot).toBeGreaterThanOrEqual(photoScrim.shade.title);
  });
});

describe('coast scene', () => {
  it.each(skyNames)('is the %s sky itself', (sky) => {
    const light = sceneLight('coast', sky);
    expect(light.gradient).toBe(skies[sky].gradient);
    expect(light.sun).toBe(skies[sky].sun);
    expect(light.land).toBe(skies[sky].land);
    expect(light.water).toBe(skies[sky].water);
    expect(light.glint).toBe(skies[sky].glint);
    expect(light.stars).toBe(skies[sky].stars);
  });
});

describe('typography', () => {
  it('sets every style in a Tupa font with room for its line', () => {
    const families = new Set(Object.values(fontFamilies));
    for (const style of Object.values(typography)) {
      expect(families.has(style.fontFamily)).toBe(true);
      expect(style.lineHeight).toBeGreaterThanOrEqual(style.fontSize);
    }
  });
});

describe('depth', () => {
  it('casts shadows away from the sun', () => {
    const morning = createTheme({ scheme: 'light', sky: 'dawn' }).depth;
    const evening = createTheme({ scheme: 'light', sky: 'dusk' }).depth;
    const x = (shadow: string) => Number.parseFloat(shadow);
    expect(x(castShadow(morning, 'md'))).toBeGreaterThan(0);
    expect(x(castShadow(evening, 'md'))).toBeLessThan(0);
  });

  it('shortens the shadow while pressed', () => {
    const d = createTheme({ scheme: 'light', sky: 'day' }).depth;
    const fall = (shadow: string) => Number.parseFloat(shadow.split(' ')[1] ?? '');
    expect(fall(castShadow(d, 'sm', 1))).toBeLessThan(fall(castShadow(d, 'sm', 0)));
    expect(castShadow(d, 'none')).toBe('none');
  });
});

describe('skyAt', () => {
  it.each([
    [7, 'dawn'],
    [12, 'day'],
    [17, 'dusk'],
    [22, 'night'],
    [3, 'night'],
  ] as const)('%i:00 is %s', (hour, sky) => {
    expect(skyAt(hour)).toBe(sky);
  });
});
