// Colors and spacing for the built-in account and guest pages.
export const portalColors = {
  light: {
    bg: { surface: '#FFFFFF', canvas: '#FBF9FA' },
    text: { primary: '#17151C', secondary: '#6A6571' },
    accent: { solid: '#6B3FA0', onSolid: '#FFFFFF', soft: '#EADFF6' },
    border: { strong: '#D2CDD6' },
    danger: { solid: '#A82830' },
  },
  dark: {
    bg: { surface: '#1A1E2A', canvas: '#0E1018' },
    text: { primary: '#EEF0F6', secondary: '#9AA1B5' },
    accent: { solid: '#9A70CE', onSolid: '#07080D', soft: '#2B1A43' },
    border: { strong: '#2E3444' },
    danger: { solid: '#E04F55' },
  },
} as const;
export const hitTarget = 44 as const;
export const radius = { xl: 22, md: 12 } as const;
export const space = { xxl: 24, xl: 20, lg: 16, md: 12, xs: 4, sm: 8 } as const;
export const typography = {
  title1: { fontSize: 28 },
  title2: { fontSize: 22 },
  title3: { fontSize: 19 },
} as const;
