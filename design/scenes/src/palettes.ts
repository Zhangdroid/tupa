/** Cool tones run from `deep` to `pale`. Light runs from `ember` to `glow`. */
export interface Palette {
  deep: string;
  mid: string;
  pale: string;
  ember: string;
  glow: string;
}

/**
 * The only colors of the scenes, in every app: the green stone of the Tupa icon with lamp light.
 * Shadows lean towards the blue of the night, and lit stone towards the cream of the page.
 */
export const palette: { light: Palette; dark: Palette } = {
  light: { deep: '#10252a', mid: '#2f6c61', pale: '#cbdcc6', ember: '#e58a3c', glow: '#fff1d6' },
  dark: { deep: '#122a2e', mid: '#2f6d62', pale: '#b9d2c2', ember: '#eb9647', glow: '#fff1d6' },
};
