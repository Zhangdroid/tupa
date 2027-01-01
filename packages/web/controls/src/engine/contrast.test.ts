import { afterEach, describe, expect, test } from 'vite-plus/test';
import { tokens } from '../../../../shared/design/tokens/generated/tokens';
import { colors, lens, materials, type Rgb, rgb, setDark, setOnPhoto } from './materials';

/* Text needs 4.5:1 and the parts of a control that show its state need 3:1 (WCAG 2.2 AA). */
const TEXT = 4.5;
const PART = 3;

const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};
/** A translucent layer (red, green, blue, opacity) over a solid color. */
const over = (tint: number[], below: Rgb) =>
  below.map((value, i) => value + (tint[i]! - value) * tint[3]!) as Rgb;

afterEach(() => {
  setDark(false);
  setOnPhoto(undefined);
});

describe.each(['light', 'dark'] as const)('%s mode', (mode) => {
  const token = (name: keyof typeof tokens.color) => rgb(tokens.color[name][mode]);
  const surfaces = () => {
    setDark(mode === 'dark');
    const page = token('page');
    const card = over(materials.panel().tint, page);
    const bar = over(materials.bar().tint, page);
    return {
      page,
      card,
      bar,
      field: over(materials.field().tint, card),
      track: over(materials.track().tint, card),
      button: over(materials.button().tint, card),
      pageField: over(materials.field().tint, page),
      pageTrack: over(materials.track().tint, page),
      pageButton: over(materials.button().tint, page),
      barButton: over(materials.button().tint, bar),
      selected: over(lens([0, 0, 0, 0, 0], 0).tint, card),
    };
  };

  test.each(['ink', 'muted', 'accentText', 'danger'] as const)('%s text is readable', (name) => {
    for (const [surface, color] of Object.entries(surfaces())) {
      expect(contrast(token(name), color), `${name} on ${surface}`).toBeGreaterThanOrEqual(TEXT);
    }
  });

  // With the strength that the photo page works out for the brightness, see `shadeStrength`. The page
  // is always dark there.
  test.skipIf(mode === 'light').each([
    ['white', [1, 1, 1], 0.72],
    ['black', [0, 0, 0], 0.5],
  ] as const)('text on a card over a %s photo is readable', (_, photo, strength) => {
    setDark(true);
    setOnPhoto(strength);
    const card = over(materials.panel().tint, [...photo]);
    expect(contrast(token('ink'), card)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(token('muted'), card)).toBeGreaterThanOrEqual(TEXT);
  });

  test('text on filled controls is readable', () => {
    surfaces();
    expect(contrast(token('onInk'), token('ink'))).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(token('onAccent'), token('accent'))).toBeGreaterThanOrEqual(TEXT);
    expect(contrast([1, 1, 1], colors.dangerFill())).toBeGreaterThanOrEqual(TEXT);
  });

  test('filled controls stand out', () => {
    const { page, card, track } = surfaces();
    for (const below of [page, card, track]) {
      expect(contrast(token('ink'), below)).toBeGreaterThanOrEqual(PART);
      expect(contrast(token('accent'), below)).toBeGreaterThanOrEqual(PART);
    }
  });

  test('the outline of an empty control is visible', () => {
    const { card, page } = surfaces();
    const hex = tokens.color.outline[mode];
    const outline = [...rgb(hex), parseInt(hex.slice(7), 16) / 255];
    for (const below of [page, card]) {
      expect(contrast(over(outline, below), below)).toBeGreaterThanOrEqual(PART);
    }
  });
});
