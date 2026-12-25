import { expect, it } from 'vite-plus/test';
import given from '../../shared/Tests/places.json';
import table from '../../shared/places.json';
import guesses from '../../shared/Tests/guesses.json';
import { findZones, guessPlace, placesIn } from './places';

it.each(given as [string, string, ...string[]][])(
  'finds the places in “%s”',
  (text, locale, ...names) => {
    expect(placesIn(text, locale)).toEqual(names);
  },
);

it.each(guesses as [string, string, string][])(
  'knows where “%s” is, in any language',
  (text, timeZone, currency) => {
    expect(guessPlace(text)).toMatchObject({ timeZone, currency });
  },
);
it('finds every name in its own entry, although one can hide in another', () => {
  // The first match wins: 德里 (Delhi) is a part of 马德里 (Madrid).
  for (const { timeZone, scene, chinese } of table)
    for (const name of chinese)
      expect([name, guessPlace(name)]).toMatchObject([name, { timeZone, scene }]);
});

it('finds a time zone by its city and by what its time is called', () => {
  expect(findZones('los ang', 'en-US')[0]).toMatchObject({
    id: 'America/Los_Angeles',
    title: 'Los Angeles',
  });
  expect(findZones('日本', 'zh-CN').map(({ id }) => id)).toContain('Asia/Tokyo');
  expect(findZones('', 'en-US')).toEqual([]);
});
