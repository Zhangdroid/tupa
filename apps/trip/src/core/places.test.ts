import { expect, it } from 'vite-plus/test';
import given from '../../shared/Tests/places.json';
import { placesIn } from './places';

it.each(given as [string, string, ...string[]][])(
  'finds the places in “%s”',
  (text, locale, ...names) => {
    expect(placesIn(text, locale)).toEqual(names);
  },
);
