import { expect, it } from 'vite-plus/test';
import { readView, viewKey } from './view';

const view = { turn: 1, x: 0.25, y: 0, width: 0.5, height: 1, ratio: 0.75 } as const;

it('reads how a photo is shown, and shows all of it where that makes no sense', () => {
  expect(readView(view)).toEqual(view);
  for (const odd of [
    ...[undefined, null, 'left', []],
    { ...view, turn: 4 },
    { ...view, x: 0.6 },
    { ...view, width: 0 },
    { ...view, ratio: Number.NaN },
  ])
    expect(readView(odd)).toBeUndefined();
});

it('tells two views of one file apart', () => {
  expect(viewKey(undefined)).toBe('');
  expect(viewKey(view)).not.toBe(viewKey({ ...view, turn: 3 }));
});
