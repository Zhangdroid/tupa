import { refsIn } from './refs';
import { plain, type Note } from './read';

/** A line with a box, counted from the top of the note. */
export interface Item {
  note: Note;
  index: number;
  words: string;
  done: boolean;
}

/** The text with everything inside code taken out, so that each sign keeps its place. */
const outsideCode = (content: string) =>
  content.replace(/^(```|~~~)[^]*?^\1/gm, (code) => code.replace(/[^\n]/g, ' '));
const box = /^(\s*(?:>\s*)*[-*+] \[)([ xX])\](.*)$/gm;

export const itemsOf = (note: Note): Item[] =>
  [...outsideCode(note.content).matchAll(box)].map(([, , sign, words], index) => ({
    ...{ note, index },
    words: plain(words!).trim(),
    done: sign !== ' ',
  }));

/** The same text with one box ticked or empty again. Every other sign stays as it was written. */
export function tick(content: string, index: number, done: boolean) {
  const found = [...outsideCode(content).matchAll(box)][index];
  if (!found) return content;
  const at = found.index + found[1]!.length;
  return content.slice(0, at) + (done ? 'x' : ' ') + content.slice(at + 1);
}

const month = 31 * 86_400_000;
/**
 * The notes that still matter: about a trip that is not over, kept on top, or changed in the last month. Boxes that
 * stayed empty on the packing list of an old trip do not greet anyone every day.
 */
export function currentNotes(
  notes: readonly Note[],
  /** With the last day of each. */
  trips: readonly { id: string; to: string }[],
  now: number,
  today: string,
) {
  const isAhead = new Map(trips.map(({ id, to }) => [id, !to || to >= today]));
  return notes.filter((note) => {
    const about = refsIn(note.content).flatMap(({ id }) => isAhead.get(id) ?? []);
    if (about.length && !about.includes(true)) return note.star;
    return about.includes(true) || note.star || now - note.changed < month;
  });
}
