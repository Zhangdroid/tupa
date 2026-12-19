import { createTheme, glyph, skies } from '@tupa/tokens';
import { describe, expect, it } from 'vite-plus/test';

import { SITE_SKY, tokensCss } from './tokens-css';

describe('tokensCss', () => {
  const css = tokensCss('fonts/gabarito.woff2');

  it('carries the site sky gradient from the tokens', () => {
    for (const [color] of skies[SITE_SKY].gradient) expect(css).toContain(color);
    expect(css).toMatch(/--sky-gradient: linear-gradient\(180deg, /);
  });

  it('has light colors on :root and dark ones under prefers-color-scheme', () => {
    const light = createTheme({ scheme: 'light', sky: SITE_SKY }).color;
    const dark = createTheme({ scheme: 'dark', sky: SITE_SKY }).color;
    const [base = '', night = ''] = css.split('@media (prefers-color-scheme: dark)');
    expect(base).toContain(`--color-bg-canvas: ${light.bg.canvas};`);
    expect(base).toContain(`--color-accent-solid: ${light.accent.solid};`);
    expect(night).toContain(`--color-bg-canvas: ${dark.bg.canvas};`);
    expect(night).toContain(`--color-text-primary: ${dark.text.primary};`);
  });

  it('sets type in rem and tracking in em, so it follows the reader’s text size', () => {
    expect(css).toContain('--type-body-size: 1.0625rem;');
    expect(css).toContain('--type-hero-tracking: -0.03em;');
    expect(css).toContain('--type-eyebrow-transform: uppercase;');
  });

  it('paints the glyphs in both schemes', () => {
    const [base = '', night = ''] = css.split('@media (prefers-color-scheme: dark)');
    expect(base).toContain(`--glyph-flight-top: ${glyph.light.flight.top};`);
    expect(night).toContain(`--glyph-flight-top: ${glyph.dark.flight.top};`);
  });

  it('declares the self-hosted font', () => {
    expect(css).toContain("src: url('fonts/gabarito.woff2') format('woff2');");
  });
});
