import type { CloudRecord } from '@tupa/schemas';
import { refsIn, type Ref } from './refs';

/** Notes are the same records that `/data` shows and an assistant writes, so no app has a type of its own. */
export const noteType = 'tupa.note';

export interface Note {
  id: string;
  zoneId: string;
  /** What it is called everywhere. Without a title of its own these are its first words. */
  title: string;
  /** Whether a person gave it that title. */
  named: boolean;
  /** Markdown. */
  content: string;
  tags: string[];
  star: boolean;
  /** When its words last changed. A star is no change. */
  changed: number;
  /** Boxes that are not ticked off, and those that are. */
  open: number;
  done: number;
  refs: Ref[];
  sample: boolean;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const time = (clock: string | undefined) => Number(clock?.slice(0, 13)) || 0;

/** The words without the signs of Markdown. */
export const plain = (content: string) =>
  content
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, '')
    // What makes a quote stand out, or fold.
    .replace(/^(\s*(?:>\s*)+)\[![a-zA-Z][\w-]*\][-+]?(?=\s|$)/gm, '$1')
    // The line below the head of a table, and the signs between its cells.
    .replace(/^\s*\|[-|:\s]*-[-|:\s]*\|\s*$/gm, '')
    .replace(/^\s*\|.*\|\s*$/gm, (row) =>
      row
        .replace(/(?<!\\)\|/g, ' ')
        .replace(/<br>/g, ' ')
        .trim(),
    )
    .replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s*)?/gm, '')
    .replace(
      /\*\*|~~|`|(?<=\S)[*_](?=\W|$)|(?<=^|\W)[*_](?=\S)/gm,
      (sign, at: number, all: string) => (all[at - 1] === '\\' ? sign : ''),
    )
    .replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** The first words, for a note without a title. */
export function firstWords(content: string, longest = 80) {
  const line = plain(content)
    .split('\n')
    .map((words) => words.trim())
    .find(Boolean);
  if (!line || line.length <= longest) return line ?? '';
  const cut = line.slice(0, longest);
  // Chinese has no spaces to cut at.
  const space = cut.lastIndexOf(' ');
  return (space > longest / 2 ? cut.slice(0, space) : cut).trimEnd();
}

const read = new WeakMap<CloudRecord, Note>();

export function readNote(record: CloudRecord): Note {
  const known = read.get(record);
  if (known) return known;
  const { id, zoneId, payload, updatedAt, clocks } = record;
  const content = text(payload.content);
  const edited = Date.parse(text(payload.editedAt)) || 0;
  const [written, noted] = [time(clocks['p:content']), time(clocks['p:editedAt'])];
  const boxes = content.replace(/^(```|~~~)[^]*?^\1/gm, '');
  const count = (sign: RegExp) => boxes.match(sign)?.length ?? 0;
  const named = payload.untitled !== true && Boolean(text(payload.title).trim());
  const note: Note = {
    ...{ id, zoneId, content, named },
    title: (named ? text(payload.title) : firstWords(content)) || text(payload.title),
    tags: Array.isArray(payload.tags) ? payload.tags.map(text).filter(Boolean) : [],
    star: payload.star === true,
    // An assistant writes the words without saying when, but the server knows.
    changed: edited && written < noted + 60_000 ? edited : written || time(updatedAt),
    open: count(/^\s*(?:>\s*)*[-*+] \[ \]/gm),
    done: count(/^\s*(?:>\s*)*[-*+] \[[xX]\]/gm),
    refs: refsIn(content),
    sample: payload.sample === true,
  };
  read.set(record, note);
  return note;
}
