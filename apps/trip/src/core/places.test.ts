import { expect, it } from 'vite-plus/test';
import given from '../../shared/Tests/places.json';
import { findZones, placesIn } from './places';

it.each(given as [string, string, ...string[]][])(
  'finds the places in “%s”',
  (text, locale, ...names) => {
    expect(placesIn(text, locale)).toEqual(names);
  },
);

it('finds a time zone by its city and by what its time is called', () => {
  expect(findZones('los ang', 'en-US')[0]).toMatchObject({
    id: 'America/Los_Angeles',
    title: 'Los Angeles',
  });
  expect(findZones('日本', 'zh-CN').map(({ id }) => id)).toContain('Asia/Tokyo');
  expect(findZones('', 'en-US')).toEqual([]);
});
