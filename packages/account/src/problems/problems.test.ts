import { expect, it } from 'vite-plus/test';
import { placesOf, systemOf } from './index';
import { originals } from './map';

const origin = 'https://home.example';

it('reads the places of our own files from a stack, and nothing else', () => {
  const chrome = `TypeError: Dinner with Mia
    at Xe (https://home.example/trip/assets/index-ab12.js:1:4455)
    at async https://home.example/trip/assets/index-ab12.js:2:7
    at https://home.example/trip/?token=secret:1:2
    at chrome-extension://abc/content.js:1:2
    at https://other.example/a.js:1:2`;
  const expected = [
    { file: '/trip/assets/index-ab12.js', line: 1, column: 4455 },
    { file: '/trip/assets/index-ab12.js', line: 2, column: 7 },
  ];
  expect(placesOf(chrome, origin)).toEqual(expected);
  const safari = `Xe@https://home.example/trip/assets/index-ab12.js:1:4455
@https://home.example/trip/assets/index-ab12.js:2:7
[native code]`;
  expect(placesOf(safari, origin)).toEqual(expected);
});

it('finds the code that a built file was made from', () => {
  const map = {
    sources: ['../../src/a.ts', '../../../node_modules/.pnpm/x@1/node_modules/x/b.js'],
    mappings: 'AAAA,IAAM,CCCN;;AAAA',
  };
  expect(
    originals(map, [
      { line: 1, column: 1 },
      { line: 1, column: 5 },
      { line: 1, column: 90 },
      { line: 2, column: 1 },
      { line: 3, column: 1 },
    ]),
  ).toEqual(['src/a.ts:1:1', 'src/a.ts:1:7', 'x/b.js:2:1', undefined, 'x/b.js:2:1']);
});

it('says which browser it was in a few words', () => {
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)';
  expect(systemOf(`${mac} Chrome/143.0.0.0 Safari/537.36`)).toBe('Chrome 143, Mac');
  expect(systemOf(`${mac} Chrome/143.0.0.0 Safari/537.36 Edg/142.0.0.0`)).toBe('Edge 142, Mac');
  expect(systemOf('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe(
    'Firefox 140, Linux',
  );
  expect(
    systemOf(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
    ),
  ).toBe('Safari 27, iPhone');
  expect(systemOf('something else')).toBe('Browser');
});
