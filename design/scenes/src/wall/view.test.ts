import { expect, test } from 'vite-plus/test';

const scenes = import.meta.glob<string>('../../views/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});
const pictures = import.meta.glob('../../native/Sources/TupaScenes/Views/*.webp', {
  query: '?url',
  import: 'default',
});
const namesOf = (files: object) =>
  Object.keys(files)
    .map((path) => path.replace(/.*\/|\.\w+$/g, ''))
    .toSorted();

test('each scene has the shape of a window', () => {
  for (const [path, drawing] of Object.entries(scenes))
    expect(drawing, path).toContain('viewBox="0 0 100 150" width="320" height="480"');
});

test('the iPhone has the same scenes', () => {
  expect(namesOf(pictures)).toEqual(namesOf(scenes));
});
