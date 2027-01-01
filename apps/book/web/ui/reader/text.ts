import type { Ebook } from '../../core/ebook';

export interface Hit {
  from: number;
  to: number;
  before: string;
  words: string;
  after: string;
}
/** Someone who gets more than this looks for something else. */
export const mostHits = 200;

/** How many letters to show on one side of a hit, without cutting a word in two. */
function before(text: string, at: number, room: number) {
  if (at <= room) return at;
  const part = text.slice(at - room, at);
  const space = part.search(/\s/);
  return space < 0 || space > room - 6 ? room : room - space - 1;
}
function after(text: string, at: number, room: number) {
  const part = text.slice(at, at + room);
  if (part.length < room) return part.length;
  const space = part.search(/\s\S*$/);
  return space < room / 2 ? room : space;
}

/** Every place of some words in the book. Spaces and capitals do not matter. */
export function findIn({ sections }: Pick<Ebook, 'sections'>, query: string): Hit[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const pattern = new RegExp(
    words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'),
    'giu',
  );
  // About two lines around it. A Chinese sign is as wide as two letters.
  const room = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
    query,
  )
    ? 24
    : 48;
  const hits: Hit[] = [];
  for (const { start, text } of sections) {
    const whole = text();
    for (const match of whole.matchAll(pattern)) {
      const [from, to] = [match.index, match.index + match[0].length];
      hits.push({
        ...{ from: start + from, to: start + to, words: match[0] },
        before: whole.slice(from - before(whole, from, room / 2), from),
        after: whole.slice(to, to + after(whole, to, room)),
      });
      if (hits.length === mostHits) return hits;
    }
  }
  return hits;
}
