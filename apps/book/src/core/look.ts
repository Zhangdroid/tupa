import type { Book } from './model';

/*
 * A book without a picture is bound in cloth. These are the colors that cloth for books really comes
 * in, so that a shelf looks like a shelf. design: a color says which book it is, never what to press.
 */
export const cloths = [
  '#355a50',
  '#7a3b2e',
  '#2f4a66',
  '#8a6a35',
  '#5b4a6b',
  '#44593a',
  '#8c4a55',
  '#3d5f6b',
  '#5e4433',
  '#6b6f6a',
] as const;

/** The same title always gives the same number, from 0 up to `count`. */
function pick(title: string, count: number) {
  let state = 2166136261;
  for (const letter of title) state = Math.imul(state ^ letter.codePointAt(0)!, 16777619);
  return ((state ^ (state >>> 15)) >>> 0) % count;
}
export const clothOf = ({ title }: Pick<Book, 'title'>) => cloths[pick(title, cloths.length)]!;

const luminance = (color: string) =>
  [1, 3, 5].reduce((sum, at, channel) => {
    const c = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][channel]!;
  }, 0);
export const contrast = (a: string, b: string) => {
  const [dark, light] = [luminance(a), luminance(b)].sort((a, b) => a - b) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};
// design: the two inks of a printed title. The better one of them reaches 4.5:1 on every color.
const [pale, black] = ['#ffffff', '#000000'];
export const inkOn = (color: string) =>
  contrast(color, pale) >= contrast(color, black) ? pale : black;

/** How wide one letter stands, compared with its size. */
const isWide = (text: string) => /[\u1100-\u11ff\u2e80-\uffef]/.test(text);
const wide = (text: string) =>
  [...text].reduce((sum, letter) => sum + (isWide(letter) ? 1.06 : 0.6), 0);

/**
 * The letters of a title on cloth, in hundredths of the width of the cover. A long title is smaller,
 * and the longest word always fits on one line.
 */
export function printSize(title: string) {
  const longest = Math.max(...title.split(/[\s-]+/).map((word) => (isWide(word) ? 1 : wide(word))));
  const whole = wide(title) > 26 ? 9 : wide(title) > 13 ? 11.5 : 13.5;
  return Math.round(Math.min(whole, 76 / longest) * 10) / 10;
}

/**
 * The language of a title in Latin letters on a page in another one. Without it a Chinese page sets
 * the apostrophe of “Alice’s” as wide as a sign.
 */
export const scriptOf = (title: string) =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(title)
    ? undefined
    : 'en';
