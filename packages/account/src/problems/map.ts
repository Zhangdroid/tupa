/*
 * Turns a place in a built file, such as `index-ab12.js:1:4455`, into the place in the code it was
 * made from. The build puts a source map beside each file. It is only fetched once something broke.
 */

export interface SourceMap {
  sources: string[];
  mappings: string;
}

const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** The numbers of one entry. Six bits for each letter: five of the number, and one that says it goes on. */
function numbers(entry: string) {
  const found: number[] = [];
  let value = 0;
  let shift = 0;
  for (const letter of entry) {
    const bits = digits.indexOf(letter);
    value += (bits & 31) * 2 ** shift;
    shift += 5;
    if (bits & 32) continue;
    found.push(value % 2 ? -Math.floor(value / 2) : value / 2);
    value = shift = 0;
  }
  return found;
}

/** Without the way up from the built file, and a library by its own name. */
const plain = (source: string) =>
  source
    .replace(/^.*node_modules\//, '')
    .replace(/^(\.\.?\/)+/, '')
    .replace(/[?#].*$/, '');

/** `line` and `column` count from 1, as in a stack. Several places of one file are found in one pass. */
export function originals(map: SourceMap, places: readonly { line: number; column: number }[]) {
  const found: (string | undefined)[] = places.map(() => undefined);
  let [source, from, at] = [0, 0, 0];
  const last = Math.max(...places.map(({ line }) => line));
  for (const [row, line] of map.mappings.split(';', last).entries()) {
    let column = 0;
    for (const entry of line.split(',')) {
      const [step = 0, ...rest] = numbers(entry);
      column += step;
      if (rest.length < 3) continue;
      source += rest[0]!;
      from += rest[1]!;
      at += rest[2]!;
      const name = map.sources[source];
      for (const [i, place] of places.entries())
        if (name && place.line === row + 1 && column < place.column)
          found[i] = `${plain(name)}:${from + 1}:${at + 1}`;
    }
  }
  return found;
}
