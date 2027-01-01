export const folded = (words: string) => words.normalize('NFKC').toLowerCase();
/** What `folded` made of the words that someone looks for, one by one. */
export const partsOf = (q: string) => folded(q).split(/\s+/).filter(Boolean);

/** Every word has to be somewhere: in the title, the words, a tag or the name of a record in it. */
export function matches(q: string, ...words: string[]) {
  const all = folded(words.join('\n'));
  return partsOf(q).every((part) => all.includes(part));
}
