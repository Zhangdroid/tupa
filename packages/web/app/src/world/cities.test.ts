import { readFileSync } from 'node:fs';
import { expect, it } from 'vite-plus/test';
import { Cities } from './cities';

const cities = new Cities(
  readFileSync(new URL('../../../../shared/cities/cities.txt', import.meta.url), 'utf8'),
);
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
  // As older trips and other languages have it.
  [{ name: 'Köln', country: 'DE' }, 50.93],
  [{ name: 'パリ' }, 48.85],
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

it('finds the closest city anywhere, as if it had looked at every one', () => {
  const all = cities['cities'];
  for (let at = 0; at < 200; at++) {
    const [latitude, longitude] = [((at * 37) % 170) - 85, ((at * 101) % 360) - 180];
    const narrow = Math.cos((latitude * Math.PI) / 180);
    const away = (city: { latitude?: number | undefined; longitude?: number | undefined }) => {
      const east = Math.abs(city.longitude! - longitude);
      return (city.latitude! - latitude) ** 2 + (Math.min(east, 360 - east) * narrow) ** 2;
    };
    const least = Math.min(...all.map(away));
    expect(away(cities.nearest(latitude, longitude, 'en')!)).toBeCloseTo(least, 9);
  }
});

it.each([
  ['Bali', 'en', 'Bali', 'ID'],
  ['巴厘岛', 'zh-Hans', '巴厘岛', 'ID'],
  ['バリ島', 'ja', 'バリ島', 'ID'],
  ['パリ', 'ja', 'パリ', 'FR'],
  ['京都', 'ja', '京都', 'JP'],
  ['교토', 'ko', '교토', 'JP'],
  ['紐約', 'zh-Hant', '紐約', 'US'],
  ['横滨', 'zh-Hans', '横滨', 'JP'],
  ['科隆', 'zh-Hans', '科隆', 'DE'],
  ['München', 'de', 'München', 'DE'],
  ['Londres', 'fr', 'Londres', 'GB'],
  ['Nueva York', 'es', 'Nueva York', 'US'],
  // Whoever reads another language finds it too, in the words of that one.
  ['München', 'en', 'Munich', 'DE'],
  ['Köln', 'en', 'Cologne', 'DE'],
  // A town of that name stands before a city that is only called so elsewhere.
  ['Valence', 'en', 'Valence', 'FR'],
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
