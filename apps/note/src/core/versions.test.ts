import { expect, it } from 'vite-plus/test';
import { versionsOf } from './versions';

const at = (minutes: number, content: string) => ({
  ...{ id: minutes, time: minutes * 60_000, title: '' },
  content,
});

it('keeps the last words of each time that someone wrote', () => {
  const all = [at(100, 'all gone'), at(30, 'a b c'), at(29, 'a b'), at(28, 'a')];
  expect(versionsOf(all).map(({ content }) => content)).toEqual(['all gone', 'a b c']);
});

it('keeps one for each hour of writing without a pause', () => {
  const all = Array.from({ length: 121 }, (_, i) => at(200 - i, `${i}`));
  expect(versionsOf(all).map(({ content }) => content)).toEqual(['0', '60', '120']);
});

it('leaves out what is the same or empty', () => {
  expect(versionsOf([at(90, 'a'), at(60, 'a'), at(10, '')])).toHaveLength(1);
});
