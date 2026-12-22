/** Cool tones run from `deep` to `pale`. Light runs from `ember` to `glow`. */
export interface Palette {
  deep: string;
  mid: string;
  pale: string;
  ember: string;
  glow: string;
}
export interface PalettePair {
  light: Palette;
  dark: Palette;
}

export const palettes = {
  /** Night blue with orange light. Trip uses this one. */
  dusk: {
    light: { deep: '#101c33', mid: '#3a63d8', pale: '#a9c0f6', ember: '#f0682f', glow: '#fff1d6' },
    dark: { deep: '#0c1530', mid: '#3d68e2', pale: '#b7cbfb', ember: '#f2703a', glow: '#fff1d6' },
  },
  /** The deep green of the Tupa icon with lamp light. */
  forest: {
    light: { deep: '#0c1715', mid: '#2b6459', pale: '#a5c8b8', ember: '#e58a3c', glow: '#fff1d6' },
    dark: { deep: '#0b1f1b', mid: '#357a6d', pale: '#b4d8c8', ember: '#eb9647', glow: '#fff1d6' },
  },
} satisfies Record<string, PalettePair>;
