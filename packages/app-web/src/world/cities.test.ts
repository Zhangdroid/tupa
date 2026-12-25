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
  ['Bali', 'en', 'Bali', 'ID'],
  ['巴厘岛', 'zh-Hans', '巴厘岛', 'ID'],
  ['バリ島', 'ja', 'Bali', 'ID'],
  ['Hawaii', 'en', 'Hawaii', 'US'],
  ['santor', 'en', 'Santorini', 'GR'],
  ['Queenstown', 'en', 'Queenstown', 'NZ'],
  ['Nara', 'en', 'Nara', 'JP'],
  // The town, not the islands that only begin like it.
  ['Faro', 'en', 'Faro', 'PT'],
  ['Fiji', 'en', 'Fiji', 'FJ'],
  // A small town that hardly anyone knows does not stand before a whole country.
  ['Ita', 'en', 'Italy', 'IT'],
  ['Greece', 'en', 'Greece', 'GR'],
])('knows where people travel to: %s', (text, locale, name, country) => {
  expect(cities.search(text, locale)[0]).toMatchObject({ name, country });
});

it('lets the largest city stand in for its country', () => {
  expect(cities.search('Indonesia', 'en')[0]).toMatchObject({ timeZone: 'Asia/Jakarta' });
  expect(cities.search('French Polynesia', 'en')[0]).toMatchObject({ latitude: -17.53 });
});
