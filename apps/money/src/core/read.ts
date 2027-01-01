import { parseAmount, fractionDigits } from '@tupa/app-web/money';
import { addDays } from '@tupa/app-web/time';
import words from '../../shared/words.json';
import { type Entry, type Kind, kinds, type Repeat, repeats } from './model';

// What a person wrote or said in one line becomes one entry or several. Rules read it on the device, so it works
// without a connection and nothing is sent anywhere.

export interface Draft {
  title: string;
  minor?: number;
  currency?: string;
  day?: string;
  repeat?: Repeat;
  kind?: Kind;
}
export interface Context {
  today: string;
  currency: string;
  /** Whether 4/5 is the fifth of April. */
  monthFirst: boolean;
  entries: readonly Entry[];
}

/** Stands where something was understood and taken out. */
const GAP = '\u0001';
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const spaced = /[\p{Script=Latin}\p{Script=Cyrillic}\p{N}]/u;
/** Any of these words. One in Latin letters stands alone, others can touch their neighbors. */
const anyOf = (list: readonly string[], ending = '') => {
  const sorted = [...list].sort((a, b) => b.length - a.length);
  const own = sorted.filter((word) => spaced.test(word[0]!)).map(escape);
  const others = sorted.filter((word) => !spaced.test(word[0]!)).map(escape);
  return [
    ...(own.length
      ? [`(?<![\\p{Script=Latin}\\p{N}])(?:${own.join('|')})${ending}(?![\\p{Script=Latin}\\p{N}])`]
      : []),
    ...(others.length ? [`(?:${others.join('|')})`] : []),
  ].join('|');
};
const pattern = (source: string, flags = 'iu') => new RegExp(source, flags);

const relative: [RegExp, number][] = [
  [pattern(anyOf(words.dayBefore)), -2],
  [pattern(anyOf(words.yesterday)), -1],
  [pattern(anyOf(words.today)), 0],
];
const weekdays = words.weekdays.map((names) =>
  pattern(`(?:(?<!\\p{L})(?:last|on|letzten|am|el|le)\\s+|上)?(?:${anyOf(names)})(?:\\s+dernier)?`),
);
const months = words.months.map((names) => anyOf(names));
const again = repeats.map((repeat) => [repeat, pattern(anyOf(words.repeats[repeat]))] as const);

class Reader {
  constructor(public rest: string) {}
  take<T>(find: RegExp, use: (groups: readonly (string | undefined)[]) => T | undefined) {
    const match = find.exec(this.rest);
    const value = match && use(match);
    if (!match || value === undefined || value === null) return undefined;
    this.rest =
      this.rest.slice(0, match.index) + GAP + this.rest.slice(match.index + match[0].length);
    return value;
  }
}

const pad = (value: number) => String(value).padStart(2, '0');
const isDay = (day: string) =>
  !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
/** Money is written down after it was spent, so a date without a year is the last one. */
const lastDate = (month: number, date: number, today: string) => {
  const year = Number(today.slice(0, 4));
  return [year, year - 1]
    .map((one) => `${one}-${pad(month)}-${pad(date)}`)
    .find((day) => isDay(day) && day <= today);
};

function readDay(reader: Reader, { today, monthFirst }: Context) {
  for (const [find, days] of relative) {
    const day = reader.take(find, () => addDays(today, days));
    if (day) return day;
  }
  const date = (month: number, day: number) => lastDate(month, day, today);
  const full = reader.take(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/u, ([, y, m, d]) => {
    const day = `${y}-${pad(Number(m))}-${pad(Number(d))}`;
    return isDay(day) ? day : undefined;
  });
  if (full) return full;
  const east = reader.take(/(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日号號일]?/u, ([, m, d]) =>
    date(Number(m), Number(d)),
  );
  if (east) return east;
  for (const [index, names] of months.entries()) {
    const found =
      reader.take(pattern(`(?:${names})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d.,:])`), ([, d]) =>
        date(index + 1, Number(d)),
      ) ??
      reader.take(
        pattern(`(?<![\\d.,])(\\d{1,2})(?:st|nd|rd|th|\\.|er)?\\s+(?:de\\s+|of\\s+)?(?:${names})`),
        ([, d]) => date(index + 1, Number(d)),
      );
    if (found) return found;
  }
  // 12/3 is a day only when an amount stands beside it.
  if (/\d/.test(reader.rest.replace(/\d{1,2}\/\d{1,2}/, ''))) {
    const slash = reader.take(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/u, ([, a, b]) =>
      monthFirst ? date(Number(a), Number(b)) : date(Number(b), Number(a)),
    );
    if (slash) return slash;
  }
  // The 5th, also of the month before.
  const nth = reader.take(
    /(\d{1,2})\s*[日号號일](?![元円])|(?:(?:on\s+)?the\s+)?(?<![\d.,])(\d{1,2})(?:st|nd|rd|th)(?!\p{L})/iu,
    ([, a, b]) => {
      const wanted = Number(a ?? b);
      for (let day = today, i = 0; wanted >= 1 && i < 62; day = addDays(day, -1), i++)
        if (Number(day.slice(8)) === wanted) return day;
      return undefined;
    },
  );
  if (nth) return nth;
  for (const [index, find] of weekdays.entries()) {
    // “Friday” is the last one, and today when it is Friday.
    const back = (new Date(today).getUTCDay() - index + 7) % 7;
    const day = reader.take(find, ([all]) =>
      addDays(today, -(back || (/last|上|letzte|dernier/i.test(all!) ? 7 : 0))),
    );
    if (day) return day;
  }
  return undefined;
}

const names = Object.entries(words.currencies).flatMap(([code, all]) =>
  all.map((name) => [name.toLowerCase(), code] as const),
);
const codeOf = new Map(names);
/** The signs of dollars and yen stand for several currencies. The own one comes first. */
function currencyOf(mark: string, own: string) {
  const text = mark.toLowerCase();
  if (text === '$')
    return ['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'TWD', 'MXN'].includes(own) ? own : 'USD';
  if (/^[¥￥]$/.test(text)) return own === 'JPY' ? 'JPY' : 'CNY';
  if (text === '元' && ['TWD', 'HKD'].includes(own)) return own;
  if (/^[块塊]$/.test(text) && ['TWD', 'HKD'].includes(own)) return own;
  return codeOf.get(text) ?? own;
}
const amount = "(\\d[\\d.,’']*)(?:\\s*(万|萬|千|만|천|k(?!\\p{L})))?";
const signs = [
  '$',
  '¥',
  '￥',
  ...names.map(([name]) => name).filter((name) => /[^\p{L}]$/u.test(name)),
]
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join('|');
const before = pattern(
  `(${signs}|(?<!\\p{L})(?:${Object.keys(words.currencies).join('|')})(?!\\p{L}))\\s*${amount}`,
);
const after = pattern(
  `(?<![\\d:.,])${amount}\\s*(${anyOf(names.map(([name]) => name).filter((name) => /\p{L}$/u.test(name)))}|[$€£¥￥₩])(?:(\\d)(?!\\d)(?:[毛角])?)?`,
);
const bare = pattern(
  `(?<![\\p{Script=Latin}\\d:.,/-])${amount}(?![\\d:/-]|\\p{Script=Latin})`,
  'giu',
);

function readAmount(reader: Reader, { currency: own }: Context) {
  const read = (number: string, scale: string | undefined, currency: string, tenth = '') => {
    const digits = 10 ** fractionDigits(currency);
    const clean = number.replace(/[.,’']+$/, '');
    const minor = parseAmount(tenth ? `${clean}.${tenth}` : clean, currency);
    const times = !scale ? 1 : /[万萬만]/.test(scale) ? 10_000 : 1000;
    if (minor !== undefined) return { minor: minor * times, currency };
    const value = Number(clean.replace(',', '.'));
    return scale && value > 0 ? { minor: Math.round(value * times * digits), currency } : undefined;
  };
  const found =
    reader.take(before, ([, mark, number, scale]) =>
      read(number!, scale, currencyOf(mark!, own)),
    ) ??
    reader.take(after, ([, number, scale, mark, tenth]) =>
      read(number!, scale, currencyOf(mark!, own), tenth),
    );
  if (found) return found;
  // “7-Eleven 12.50” and “2 coffees 9”: the last number that stands alone is the amount.
  const last = [...reader.rest.matchAll(bare)].at(-1);
  const value = last && read(last[1]!, last[2], own);
  if (!value) return undefined;
  reader.rest =
    reader.rest.slice(0, last.index) + GAP + reader.rest.slice(last.index + last[0].length);
  return value;
}

const edge = anyOf(words.edges);
const first = pattern(`^[\\s${GAP}\\p{P}]*(?:${edge})(?=[\\s${GAP}]|\\p{Script=Han}{2})`);
const last = pattern(`(?:${edge})[\\s${GAP}]*$`);
function clean(rest: string) {
  let title = rest;
  // Only beside something that was taken out. A name on its own keeps all its words.
  const touched = title.includes(GAP);
  for (let old = ''; touched && old !== title;) {
    old = title;
    title = title.replace(first, GAP).replace(pattern(`(?:${edge})\\s*(?=${GAP})`, 'giu'), '');
    if (title.trimEnd().endsWith(GAP) || title !== old) title = title.replace(last, GAP);
  }
  title = title
    .replace(new RegExp(`(\\p{Script=Han})\\s*${GAP}\\s*(?=\\p{Script=Han})`, 'gu'), '$1')
    .replaceAll(GAP, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,，、。.:：;；-]+|[\s,，、。.:：;；-]+$/gu, '');
  return title.charAt(0).toLocaleUpperCase() + title.slice(1);
}

const kindWords = Object.entries(words.kinds).map(
  ([kind, list]) => [kind as Kind, pattern(anyOf(list, 's?'), 'giu')] as const,
);
/** The longest word that is known decides: a gas bill is not gas. */
function kindIn(title: string): Kind | undefined {
  let best: { kind: Kind; length: number; at: number } | undefined;
  for (const [kind, find] of kindWords)
    for (const { 0: word, index } of title.matchAll(find))
      if (!best || word.length > best.length || (word.length === best.length && index < best.at))
        best = { kind, length: word.length, at: index };
  return best?.kind;
}

const same = (title: string) => title.normalize('NFKC').toLocaleLowerCase().trim();
/**
 * What it is for: what the same words were most often lately, or else what the words say. One
 * exception does not teach anything.
 */
export function guessKind(title: string, entries: readonly Entry[]): Kind | undefined {
  if (!title.trim()) return undefined;
  const wanted = same(title);
  const lately = entries
    .filter((entry) => same(entry.title) === wanted)
    .sort((a, b) => (a.day + a.id < b.day + b.id ? 1 : -1))
    .slice(0, 5);
  const rules = kindIn(title);
  const counts = kinds
    .map((kind) => ({ kind, count: lately.filter((entry) => entry.kind === kind).length }))
    .filter(({ count }) => count)
    .sort(
      (a, b) =>
        b.count - a.count ||
        Number(b.kind === lately[0]!.kind) - Number(a.kind === lately[0]!.kind),
    );
  return counts[0]?.kind ?? rules;
}

/** Reads one line. Everything it finds can still be changed in the form. */
export function readLine(line: string, context: Context): Draft {
  const reader = new Reader(line.normalize('NFC').replace(/\s+/g, ' ').trim());
  let repeat: Repeat | undefined;
  for (const [name, find] of again) repeat ??= reader.take(find, () => name);
  const day = readDay(reader, context);
  const money = readAmount(reader, context);
  const title = clean(reader.rest);
  const kind = guessKind(title, context.entries);
  return {
    title,
    ...money,
    ...(day && { day }),
    ...(repeat && { repeat }),
    ...(kind && { kind }),
  };
}

const marked = pattern(`(?:${before.source})|(?:${after.source})`, 'giu');
const amountLast = pattern(`${amount}[\\s${GAP}\\p{P}]*$`);
/** What stands between two entries. A comma inside a number is none. */
const joint = pattern(
  `\\s*(?:[、，;；]|(?<!\\d),|,(?!\\d))\\s*|(?<=\\d)\\s+(?:${words.joints.join('|')})\\s+`,
  'giu',
);
const hasMark = (text: string) => text.search(marked) >= 0;
/** A name with what it cost. In “2 cups” or “with 3 friends” the number is no amount. */
function isEntry(part: string, context: Context) {
  const { title, minor } = readLine(part, context);
  if (!title || !minor) return false;
  const reader = new Reader(part);
  for (const [name, find] of again) reader.take(find, () => name);
  readDay(reader, context);
  return hasMark(reader.rest) || amountLast.test(reader.rest);
}
/** Voices bring no commas, so an amount with its currency ends an entry too, or begins one. */
function piecesOf(text: string) {
  const cuts = [...text.matchAll(joint)].map(({ 0: { length }, index }) => [index, index + length]);
  const amounts = [...text.matchAll(marked)];
  const isFirst = amounts[0]?.index === 0;
  for (const {
    0: { length },
    index,
  } of amounts) {
    const at = isFirst ? index : index + length;
    if (at && !cuts.some(([from, to]) => from! <= at && at <= to!)) cuts.push([at, at]);
  }
  cuts.sort(([a], [b]) => a! - b!);
  return [...cuts, [text.length, text.length]].map(([end, next], index) => {
    const start = cuts[index - 1]?.[1] ?? 0;
    return { words: text.slice(start, end), joint: text.slice(end, next) };
  });
}

/**
 * Reads several entries from one line, such as “coffee 4.50, lunch 12”. A day counts for what
 * follows it too. A line that is not clearly several is one.
 */
export function readLines(line: string, context: Context): Draft[] {
  const parts: string[] = [];
  let open = '';
  for (const { words, joint } of piecesOf(line.normalize('NFC').replace(/\s+/g, ' ').trim())) {
    open += words;
    if (readLine(open, context).minor) {
      parts.push(open);
      open = '';
    } else if (open.trim()) open += joint || ' ';
  }
  if (open.trim() && parts.length) parts[parts.length - 1] += ` ${open}`;
  if (parts.length < 2 || !parts.every((part) => isEntry(part, context)))
    return [readLine(line, context)];
  let day: string | undefined;
  return parts.map((part) => {
    const draft = readLine(part, context);
    day = draft.day ?? day;
    return { ...draft, ...(day && { day }) };
  });
}
