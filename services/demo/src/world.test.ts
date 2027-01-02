import { readFileSync } from 'node:fs';
import { Cities } from '@tupa/app-web/world';
import { expect, test } from 'vite-plus/test';
import samples from '../../../apps/trip/shared/samples.en.json';
import { sampleWorld } from './world';

const list = new URL('../../../packages/shared/cities/cities.txt', import.meta.url);
const cities = new Cities(readFileSync(list, 'utf8'));
const photosOf = async (query: string) =>
  (await sampleWorld.photos!.search(query)).map(({ id }) => id);

test('every example trip finds its own photo and never that of another', async () => {
  for (const { title, place, photo } of samples) {
    const found = new Set(await photosOf(place.name));
    // The apps ask with the English name of the closest city.
    const city = cities.nearest(place.latitude, place.longitude, 'en')!;
    for (const id of await photosOf(city.name)) found.add(id);
    expect([...found], title).toEqual(photo ? [photo.id] : []);
  }
});

test('a place without a photo gets none, whatever letters or country it shares with another', async () => {
  // "Seven days in Kyoto" once gave its photo to every place with "in" in its name.
  for (const query of [
    'Santorini',
    'Berlin',
    'Dublin',
    'Osaka Japan',
    'Porto Portugal',
    'Kyotango',
  ])
    expect(await photosOf(query), query).toEqual([]);
  for (const query of ['Kyoto Japan', 'kyoto', '京都', 'Reykjavik Iceland', 'Iceland'])
    expect(await photosOf(query), query).toHaveLength(1);
});

test('a train or a flight of an example is no place to go to', async () => {
  const search = (q: string) => sampleWorld.places!.search({ q, language: 'en' });
  for (const q of ['Lisbon', 'Nara', 'Taipei'])
    for (const { name } of await search(q)) expect(name).not.toContain('→');
  expect(await search('Ryōan-ji')).toHaveLength(1);
});
