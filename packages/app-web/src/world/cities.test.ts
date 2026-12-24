import { readFileSync } from 'node:fs';
import { expect, it } from 'vite-plus/test';
import { Cities } from './cities';

const cities = new Cities(readFileSync(new URL('cities.txt', import.meta.url), 'utf8'));
const LA = 'America/Los_Angeles';

it.each([
  [{ name: 'San Diego', detail: 'California, USA', country: 'US', timeZone: LA }, 32.72],
  [{ name: 'San Diego', timeZone: LA }, 32.72],
  // Everything in one field, as an assistant may write it.
  [{ name: 'San Diego, California, USA', timeZone: LA }, 32.72],
  [{ name: '圣地亚哥', country: 'CL' }, -33.46],
  // In Chinese it has the name of the capital of Chile.
  [{ name: '圣地亚哥', country: 'US', timeZone: LA }, 32.72],
  [{ name: '圣地亚哥', country: 'US', timeZone: 'America/New_York' }, undefined],
  [{ name: '京都', timeZone: 'Asia/Tokyo' }, 35.02],
  [{ name: 'Nowhere at all' }, undefined],
])('finds the position of %o', (place, latitude) => {
  const found = cities.locate(place)?.latitude;
  if (latitude === undefined) expect(found).toBeUndefined();
  else expect(found).toBeCloseTo(latitude, 1);
});

it.each([
  // Beside the middle of Berlin lies one of its districts.
  [52.521, 13.401, 'Berlin'],
  [48.86, 2.38, 'Paris'],
  [35.02, 135.78, 'Kyoto'],
  // Towns near a large city keep their own names.
  [37.87, -122.27, 'Berkeley'],
  [48.8, 2.13, 'Versailles'],
])('names what lies around %d, %d', (latitude, longitude, name) => {
  expect(cities.around(latitude, longitude, 'en')?.name).toBe(name);
});
