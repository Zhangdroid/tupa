/**
 * Raw color scales: paper for the page, and one accent scale per sky. Color
 * literals live only in packages/tokens; everything else reads semantic colors
 * from a theme.
 */

export type Scale = {
  readonly 50: string;
  readonly 100: string;
  readonly 200: string;
  readonly 300: string;
  readonly 400: string;
  readonly 500: string;
  readonly 600: string;
  readonly 700: string;
  readonly 800: string;
  readonly 900: string;
};

export type NeutralScale = {
  readonly 0: string;
  readonly 25: string;
  readonly 50: string;
  readonly 100: string;
  readonly 200: string;
  readonly 300: string;
  readonly 400: string;
  readonly 500: string;
  readonly 600: string;
  readonly 700: string;
  readonly 800: string;
  readonly 900: string;
  readonly 950: string;
  readonly 975: string;
};

/** Paper by day: a faintly violet grey, so the sheet sits well under any sky. */
export const paper: NeutralScale = {
  0: '#FFFFFF',
  25: '#FBF9FA',
  50: '#F6F4F7',
  100: '#F0EDF2',
  200: '#E8E4EA',
  300: '#D2CDD6',
  400: '#A9A3AF',
  500: '#857F8C',
  600: '#6A6571',
  700: '#4D4955',
  800: '#2E2B34',
  900: '#17151C',
  950: '#0F0E13',
  975: '#07070A',
};

/** Paper by night: blue-black, lit from the sky above. */
export const nightPaper: NeutralScale = {
  0: '#FFFFFF',
  25: '#F7F8FB',
  50: '#EEF0F6',
  100: '#DCE0EA',
  200: '#C2C8D6',
  300: '#9AA1B5',
  400: '#7A8299',
  500: '#626A80',
  600: '#474E62',
  700: '#2E3444',
  800: '#232836',
  900: '#1A1E2A',
  950: '#0E1018',
  975: '#07080D',
};

/** Dawn: terracotta, the first warm light on the hills. */
export const ember: Scale = {
  50: '#FDF1EC',
  100: '#FADDD1',
  200: '#F4B9A2',
  300: '#EC9172',
  400: '#DF6C48',
  500: '#CC5733',
  600: '#B04628',
  700: '#8C3820',
  800: '#692B1A',
  900: '#461D12',
};

/** Day: lake blue under a high sun. */
export const lake: Scale = {
  50: '#EEF4FC',
  100: '#D6E5F8',
  200: '#ADCAF1',
  300: '#7EAAE7',
  400: '#4F88DA',
  500: '#2F6DC6',
  600: '#2159A8',
  700: '#1C4787',
  800: '#173867',
  900: '#102747',
};

/** Dusk: violet, the sky just after the sun has gone. */
export const heather: Scale = {
  50: '#F6F1FB',
  100: '#EADFF6',
  200: '#D4BFEC',
  300: '#B898DF',
  400: '#9A70CE',
  500: '#8152BA',
  600: '#6B3FA0',
  700: '#553281',
  800: '#402662',
  900: '#2B1A43',
};

/** Night: periwinkle starlight. */
export const starlight: Scale = {
  50: '#F0F2FF',
  100: '#DDE2FF',
  200: '#BCC6FF',
  300: '#9AA9FF',
  400: '#7C8EF8',
  500: '#6173E6',
  600: '#4C5BC8',
  700: '#3D49A1',
  800: '#2F387B',
  900: '#212754',
};

export const pine: Scale = {
  50: '#EEF6F1',
  100: '#D5E9DD',
  200: '#AED4BE',
  300: '#7FB898',
  400: '#4F9873',
  500: '#2F7A57',
  600: '#236446',
  700: '#1C5039',
  800: '#163F2D',
  900: '#0F2C20',
};

export const berry: Scale = {
  50: '#FDEEEE',
  100: '#FAD4D4',
  200: '#F4A9AA',
  300: '#EC7A7D',
  400: '#E04F55',
  500: '#C9343C',
  600: '#A82830',
  700: '#862128',
  800: '#661B20',
  900: '#461316',
};

export const amber: Scale = {
  50: '#FFF8E6',
  100: '#FDEDBF',
  200: '#FADB85',
  300: '#F5C24A',
  400: '#E9A81F',
  500: '#CC8A0E',
  600: '#A66C0A',
  700: '#82540B',
  800: '#5F3E0B',
  900: '#3F2A08',
};
