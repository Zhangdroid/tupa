/** Apart from the sources, because the setup scripts read it with plain Node. */
export const worldKeys = [
  'TUPA_UNSPLASH_KEY',
  'TUPA_APPLE_TEAM_ID',
  'TUPA_APPLE_MAPS_KEY_ID',
  'TUPA_APPLE_MAPS_KEY',
  'TUPA_WEATHER',
  'TUPA_LANDMARKS',
  'TUPA_RATES',
  'TUPA_AERODATABOX_KEY',
  'TUPA_PAGES',
] as const;
export type WorldEnv = { [K in (typeof worldKeys)[number]]?: string | undefined };
