/** One word that someone typed, and how the same word may really be written. */

/** Scripts with letters. In the others a slip gives another word, not a misspelled one. */
const letters = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]{4,40}$/u;
export const maySlip = (word: string) => letters.test(word);

/**
 * Patterns for LIKE that find every word one slip away: a letter too many, a missing one, a wrong
 * one, or two that changed places.
 */
export function slips(word: string): string[] {
  const all = [...word];
  const found = new Set<string>();
  for (let i = 0; i <= all.length; i++) {
    const [before, after] = [all.slice(0, i), all.slice(i)];
    found.add([...before, '_', ...after].join(''));
    if (!after.length) continue;
    found.add([...before, '_', ...after.slice(1)].join(''));
    found.add([...before, ...after.slice(1)].join(''));
    if (after.length > 1) found.add([...before, after[1], after[0], ...after.slice(2)].join(''));
  }
  return [...found].map((one) => `%${one}%`);
}

/** Whether one slip turns the first word into the second. */
export function isSlip(typed: string, meant: string): boolean {
  const [a, b] = [[...typed], [...meant]];
  if (typed === meant || Math.abs(a.length - b.length) > 1) return false;
  let from = 0;
  while (from < a.length && a[from] === b[from]) from++;
  const same = (i: number, j: number) => a.slice(i).join('') === b.slice(j).join('');
  return (
    same(from + 1, from + 1) ||
    same(from + 1, from) ||
    same(from, from + 1) ||
    (a[from] === b[from + 1] && a[from + 1] === b[from] && same(from + 2, from + 2))
  );
}

/** The word that most of these texts have in its place. */
export function meantIn(texts: readonly string[], typed: string): string | undefined {
  const counts = new Map<string, number>();
  for (const text of texts)
    for (const word of new Set(text.match(/\p{L}+/gu)))
      if (isSlip(typed, word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0]?.[0];
}

/**
 * What the words were meant to be, where these texts are everything there is. A word that is in one
 * of them stays. Nothing when no word changes, or when one of them is nowhere and like nothing.
 */
export function rightWords(texts: readonly string[], words: readonly string[]) {
  const right = words.map((word) =>
    texts.some((text) => text.includes(word))
      ? word
      : maySlip(word)
        ? meantIn(texts, word)
        : undefined,
  );
  if (right.some((word) => word === undefined)) return undefined;
  const said = right.join(' ');
  return said === words.join(' ') ? undefined : said;
}
