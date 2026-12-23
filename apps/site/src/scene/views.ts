/** How each model stands in its still picture. models/stills.mjs and models/render.mjs make them so. */
type House = { shape: number; facing: number; up: number; aspect: number };
type Thing = House & { zoom: number };

const HOUSE = { facing: -0.36, up: 0.2, aspect: 880 / 786 };
const THING = { aspect: 880 / 720 };
export const VIEWS = {
  computer: { ...HOUSE, shape: 0 },
  nas: { ...HOUSE, shape: 1 },
  rack: { ...HOUSE, shape: 2 },
  cloud: { ...HOUSE, shape: 3 },
  letter: { shape: 5, facing: -0.3, up: 0.2, aspect: 1284 / 1366 },
  suitcase: { ...THING, shape: 0, facing: -0.42, up: 0.2, zoom: 1.2 },
  phone: { ...THING, shape: 1, facing: -0.3, up: 0.2, zoom: 1.12 },
  padlock: { ...THING, shape: 2, facing: -0.38, up: 0.18, zoom: 1.2 },
  home: { shape: 0, facing: -0.24, up: 0.2, zoom: 0.97, aspect: 900 / 700 },
  cabinet: { shape: 3, facing: 0, up: 0.12, zoom: 0.97, aspect: 1 },
} satisfies Record<string, House | Thing>;
export type ModelName = keyof typeof VIEWS;
