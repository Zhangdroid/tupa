import { expect, it } from 'vite-plus/test';
import { sentencesIn } from '@tupa/app-web/reading';
import { findIn } from './text';

it('cuts a paragraph into sentences that know their place', () => {
  const text = '学而时习之，不亦说乎？有朋自远方来，不亦乐乎？';
  const found = sentencesIn(text, 100, 'zh');
  expect(found.map(({ words }) => words)).toEqual([
    '学而时习之，不亦说乎？',
    '有朋自远方来，不亦乐乎？',
  ]);
  for (const { from, to, words } of found) expect(text.slice(from - 100, to - 100)).toBe(words);
});

it('breathes in a long sentence and loses no word', () => {
  const text = `${'one two three, '.repeat(40)}end.`;
  const found = sentencesIn(text, 0, 'en');
  expect(found.length).toBeGreaterThan(3);
  expect(Math.max(...found.map(({ words }) => words.length))).toBeLessThanOrEqual(160);
  expect(found.map(({ from, to }) => text.slice(from, to)).join('')).toBe(text);
});

it('leaves out what nobody can say, and lives with an odd language', () => {
  expect(sentencesIn('* * *', 0, 'not a language')).toEqual([]);
});

const sections = ['Call me Ishmael. Some years ago', 'the WHALE, a whale? (yes)'];
const book = {
  sections: sections.map((text, n) => ({
    ...{ start: n * 100, letters: text.length, text: () => text },
    make: () => ({}) as HTMLElement,
  })),
};
it('finds words in the whole book', () => {
  expect(findIn(book, 'whale').map(({ from }) => from)).toEqual([104, 113]);
  expect(findIn(book, ' call  ME ')[0]).toMatchObject({
    from: 0,
    to: 7,
    after: ' Ishmael. Some years ago',
  });
  expect(findIn(book, 'whale? (')).toHaveLength(1);
  expect(findIn(book, '  ')).toEqual([]);
});
