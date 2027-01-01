import { expect, it } from 'vite-plus/test';
import { group, inView, nearby } from './group';

it('gathers signs that would cover each other', () => {
  const all = [
    { place: 'hotel', x: 0, y: 0 },
    { place: 'cafe', x: 10, y: 10 },
    { place: 'park', x: 100, y: 0 },
  ];
  expect(group(all).map(({ places }) => places)).toEqual([['hotel', 'cafe'], ['park']]);
  // The chosen one stands for its group.
  const chosen = all.map((one) => ({ ...one, first: one.place === 'cafe' }));
  expect(group(chosen)[0]).toEqual({ places: ['cafe', 'hotel'], x: 10, y: 10 });
  const quiet = all.map((one) => ({ ...one, quiet: one.place === 'cafe' }));
  expect(group(quiet)[0]!.places).toEqual(['hotel']);
});

it('leaves out what is on another continent', () => {
  const kyoto = { latitude: 35, longitude: 135.7 };
  const nara = { latitude: 34.7, longitude: 135.8 };
  expect(nearby([{ latitude: 31.1, longitude: 121.8 }, kyoto, nara])).toEqual([kyoto, nara]);
  expect(nearby([])).toEqual([]);
});

it('shows the places of a chosen day, and all when that day has none', () => {
  const all = [{ id: 'hotel' }, { id: 'cafe' }];
  expect(inView(all, new Set(['hotel']))).toEqual([{ id: 'cafe' }]);
  expect(inView(all, new Set(['hotel', 'cafe']))).toEqual(all);
  expect(inView(all)).toEqual(all);
});
